// What the server does for the Literature pane, on a machine's files (`MachineFiles`, the part of pi-env's `ExecutionEnv`
// it uses): find the reviews below a folder, and page through a review's papers. Pure of Pi Roam's objects, so tests
// run it on a stand-in.
//
// Finding: one native walk on the machine (`listFiles`: one request, bounded in entries, bytes and time) for every
// literature_review/<name>/review.json; where the machine can't list (an older daemon), a walk of its folders, a few at
// a time and bounded too. Each review.json found is read, a few at a time. The page gets small rows.
//
// Papers: a review's outputs/search_results.json (else its analysis_object.json's papers) read once, kept as cards by
// its path, size and change time, and handed out a page at a time. The page never downloads the file, whatever its
// size; the server refuses one past `PAPERS_FILE_MAX`.

import type { Context } from "@earendil-works/pi-roam/v1";
import type { PaperRow, ReviewFound } from "./contract.ts";
import { type Paper, papersOf, parseReview, type Review } from "./reviews.ts";

/** A file or folder as the machine answers it. */
export type FileFacts = {
	readonly name: string;
	readonly path: string;
	readonly kind: "file" | "directory" | "symlink";
	readonly size: number;
	readonly mtimeMs?: number;
};

type Answer<T> =
	| { readonly ok: true; readonly value: T }
	| { readonly ok: false; readonly error: { readonly code: string; readonly message: string } };

/** What of a machine's files the library uses (pi-env's `ExecutionEnv`). */
export type MachineFiles = {
	listFiles?(
		path: string,
		options: {
			hidden?: boolean;
			gitignore?: boolean;
			exclude?: readonly string[];
			maxEntries?: number;
			maxBytes?: number;
			timeoutMs?: number;
		},
		context: Context,
	): Promise<Answer<{ entries: readonly { path: string; kind: string }[]; truncated: boolean }>>;
	listDir(path: string, context: Context): Promise<Answer<readonly FileFacts[]>>;
	fileInfo(path: string, context: Context): Promise<Answer<FileFacts>>;
	readTextFile(path: string, context: Context): Promise<Answer<string>>;
};

/** The name of the folder that holds the reviews, as pi-cite writes them. */
export const REVIEWS = "literature_review";

/** The bounds of one native walk: entries, bytes of paths, time. */
export const LIST_BOUNDS = { maxEntries: 300_000, maxBytes: 12 * 1024 * 1024, timeoutMs: 8_000 } as const;

/** The fallback walk: how deep, how many folders, how many listed at once. */
export const WALK = { depth: 8, folders: 5_000, parallel: 8 } as const;

/** How many files (review.json) are read at once. */
export const READS_PARALLEL = 8;

/** The largest papers file the server reads: past it a review's papers are `tooLarge`. */
export const PAPERS_FILE_MAX = 64 * 1024 * 1024;

/** Folders never walked into: tools' and environments' own, which hold no reviews but many folders. */
export const SKIPPED: readonly string[] = [
	"node_modules",
	"__pycache__",
	"site-packages",
	"venv",
	"renv",
	"dist",
	"build",
	"target",
	"Library",
	".git",
];

// --- Paths -------------------------------------------------------------------------------------------------------

function trimmed(path: string): string {
	return path.length > 1 ? path.replace(/\/+$/, "") : path;
}

function joined(folder: string, name: string): string {
	return folder.endsWith("/") ? `${folder}${name}` : `${folder}/${name}`;
}

function baseName(path: string): string {
	const at = trimmed(path);
	return at.slice(at.lastIndexOf("/") + 1);
}

function parentOf(path: string): string {
	const at = trimmed(path);
	const cut = at.lastIndexOf("/");
	return cut <= 0 ? "/" : at.slice(0, cut);
}

/** `path` relative to `root`: "" for the root itself. */
function relative(root: string, path: string): string {
	const base = trimmed(root);
	if (path === base) return "";
	return path.startsWith(`${base}/`) ? path.slice(base.length + 1) : path;
}

/** `items` mapped by `each`, at most `parallel` at once, in order. */
async function pooled<T, R>(items: readonly T[], parallel: number, each: (item: T) => Promise<R>): Promise<R[]> {
	const out: R[] = new Array(items.length);
	let next = 0;
	const worker = async () => {
		while (next < items.length) {
			const at = next++;
			out[at] = await each(items[at]!);
		}
	};
	await Promise.all(Array.from({ length: Math.min(parallel, items.length) }, worker));
	return out;
}

// --- Finding reviews ---------------------------------------------------------------------------------------------

const REVIEW_JSON = /(^|\/)literature_review\/[^/]+\/review\.json$/;

/** The review folders below `folder` by one native walk; `undefined` where the machine can't list. */
async function listedReviewFolders(
	files: MachineFiles,
	folder: string,
	ctx: Context,
): Promise<{ folders: string[]; partial: boolean } | undefined> {
	if (files.listFiles === undefined) return undefined;
	const listed = await files.listFiles(
		folder,
		{ hidden: false, gitignore: false, exclude: SKIPPED, ...LIST_BOUNDS },
		ctx,
	);
	if (!listed.ok) return listed.error.code === "not_supported" ? undefined : { folders: [], partial: true };
	const folders = listed.value.entries
		.filter((entry) => entry.kind === "file" && REVIEW_JSON.test(entry.path))
		.map((entry) => joined(folder, parentOf(entry.path)));
	return { folders, partial: listed.value.truncated };
}

/** The review folders below `folder` by walking its folders, a few at a time, within `WALK`. */
async function walkedReviewFolders(
	files: MachineFiles,
	folder: string,
	ctx: Context,
): Promise<{ folders: string[]; partial: boolean }> {
	const roots: string[] = [];
	let level = [folder];
	let listed = 0;
	let partial = false;
	for (let depth = 0; level.length > 0; depth++) {
		if (depth > WALK.depth) {
			partial = true;
			break;
		}
		const room = WALK.folders - listed;
		if (level.length > room) partial = true;
		const batch = level.slice(0, Math.max(0, room));
		listed += batch.length;
		const answers = await pooled(batch, WALK.parallel, (at) => files.listDir(at, ctx));
		const next: string[] = [];
		batch.forEach((at, index) => {
			const answer = answers[index]!;
			if (!answer.ok) return;
			for (const entry of answer.value) {
				if (entry.kind !== "directory" || entry.name.startsWith(".") || SKIPPED.includes(entry.name)) continue;
				if (entry.name === REVIEWS) roots.push(joined(at, entry.name));
				else next.push(joined(at, entry.name));
			}
		});
		level = next;
	}
	const found = await pooled(roots, WALK.parallel, (root) => subfolders(files, root, ctx));
	return { folders: found.flat(), partial };
}

async function subfolders(files: MachineFiles, folder: string, ctx: Context): Promise<string[]> {
	const answer = await files.listDir(folder, ctx);
	return answer.ok
		? answer.value.filter((entry) => entry.kind === "directory").map((entry) => joined(folder, entry.name))
		: [];
}

async function isFile(files: MachineFiles, path: string, ctx: Context): Promise<boolean> {
	const answer = await files.fileInfo(path, ctx);
	return answer.ok && answer.value.kind === "file";
}

/** The review folders at or below `folder` (resolved): the folder itself, the reviews of a literature_review folder,
 * or those a walk finds. */
export async function reviewFolders(
	files: MachineFiles,
	folder: string,
	ctx: Context,
): Promise<{ folders: string[]; partial: boolean }> {
	if (await isFile(files, joined(folder, "review.json"), ctx)) return { folders: [folder], partial: false };
	if (baseName(folder) === REVIEWS) return { folders: await subfolders(files, folder, ctx), partial: false };
	return (await listedReviewFolders(files, folder, ctx)) ?? walkedReviewFolders(files, folder, ctx);
}

/** `text` cut to `max` characters. */
function clip(text: string, max: number): string {
	return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

/** A review as its row carries it: no keys without values, every text within the contract's bounds. */
function rowOf(review: Review): ReviewFound["review"] {
	const { artifact } = review;
	return {
		name: clip(review.name, 200),
		topic: clip(review.topic, 2000),
		paperCount: Math.max(0, Math.trunc(review.paperCount)),
		updatedAt: clip(review.updatedAt, 64),
		queries: review.queries.slice(0, 500).map((query) => clip(query, 4000)),
		artifact: {
			status: artifact.status,
			...(artifact.url === undefined ? {} : { url: clip(artifact.url, 2048) }),
			...(artifact.version === undefined || artifact.version < 1 ? {} : { version: Math.trunc(artifact.version) }),
			...(artifact.expiresAt === undefined ? {} : { expiresAt: clip(artifact.expiresAt, 64) }),
			...(artifact.error === undefined ? {} : { error: clip(artifact.error, 2000) }),
		},
	};
}

/**
 * The reviews at or below `folder` (resolved), newest first, each with where it lives relative to `folder` (the folder
 * holding its literature_review folder), and whether a bound cut the walk.
 */
export async function findReviews(
	files: MachineFiles,
	folder: string,
	ctx: Context,
): Promise<{ reviews: ReviewFound[]; partial: boolean }> {
	const { folders, partial } = await reviewFolders(files, folder, ctx);
	const read = await pooled(folders, READS_PARALLEL, async (at) => {
		const text = await files.readTextFile(joined(at, "review.json"), ctx);
		const review = text.ok ? parseReview(text.value) : undefined;
		if (review === undefined) return [];
		const holder = parentOf(parentOf(at));
		const where = at === trimmed(folder) || parentOf(at) === trimmed(folder) ? "" : relative(folder, holder);
		return [{ folder: at, where, review: rowOf(review) }];
	});
	const reviews = read
		.flat()
		.sort((a, b) => b.review.updatedAt.localeCompare(a.review.updatedAt) || a.folder.localeCompare(b.folder));
	return { reviews, partial };
}

// --- Papers ------------------------------------------------------------------------------------------------------

/** A paper as its card goes over the wire: within the contract's bounds. */
export function rowOfPaper(paper: Paper): PaperRow {
	return {
		...(paper.pmid === undefined ? {} : { pmid: clip(paper.pmid, 32) }),
		title: clip(paper.title, 2000),
		authors: paper.authors.slice(0, 4).map((name) => clip(name, 300)),
		...(paper.journal === undefined ? {} : { journal: clip(paper.journal, 500) }),
		...(paper.year === undefined ? {} : { year: Math.trunc(paper.year) }),
		...(paper.inZotero === undefined ? {} : { inZotero: paper.inZotero }),
		inPmc: paper.inPmc,
		types: paper.types.slice(0, 2).map((type) => clip(type, 200)),
	};
}

export type PapersAnswer =
	| { readonly kind: "papers"; readonly cards: readonly PaperRow[] }
	| { readonly kind: "none" }
	| { readonly kind: "tooLarge" };

/** Read papers kept by file: its path with its size and change time, so a changed file is read again. */
export class PaperCache {
	readonly #kept = new Map<string, Promise<PapersAnswer>>();
	readonly #room: number;
	constructor(room = 8) {
		this.#room = room;
	}

	/** The cards of `review`'s papers file, read once per version of the file. */
	async cards(files: MachineFiles, review: string, ctx: Context): Promise<PapersAnswer> {
		for (const name of ["outputs/search_results.json", "outputs/analysis_object.json"]) {
			const path = joined(review, name);
			const info = await files.fileInfo(path, ctx);
			if (!info.ok || info.value.kind !== "file") continue;
			if (info.value.size > PAPERS_FILE_MAX) return { kind: "tooLarge" };
			const key = `${path}\n${info.value.size}\n${info.value.mtimeMs ?? ""}`;
			let kept = this.#kept.get(key);
			if (kept === undefined) {
				kept = this.#read(files, path, ctx);
				this.#kept.set(key, kept);
				// A failed read is not kept: the next ask reads again.
				kept.catch(() => this.#kept.delete(key));
				while (this.#kept.size > this.#room) this.#kept.delete(this.#kept.keys().next().value!);
			} else {
				// Most recently used last.
				this.#kept.delete(key);
				this.#kept.set(key, kept);
			}
			const answer = await kept;
			if (answer.kind !== "none") return answer;
		}
		return { kind: "none" };
	}

	async #read(files: MachineFiles, path: string, ctx: Context): Promise<PapersAnswer> {
		const text = await files.readTextFile(path, ctx);
		if (!text.ok) throw new Error(`${path}: ${text.error.message}`);
		let json: unknown;
		try {
			json = JSON.parse(text.value);
		} catch {
			return { kind: "none" };
		}
		const papers = papersOf(json);
		return papers === undefined ? { kind: "none" } : { kind: "papers", cards: papers.map(rowOfPaper) };
	}
}

/** A page of `answer`'s cards. */
export function pageOf(
	answer: PapersAnswer,
	offset: number,
	limit: number,
): { kind: "papers" | "none" | "tooLarge"; total: number; papers: PaperRow[] } {
	if (answer.kind !== "papers") return { kind: answer.kind, total: 0, papers: [] };
	return { kind: "papers", total: answer.cards.length, papers: answer.cards.slice(offset, offset + limit) };
}

// --- The reviews cache -------------------------------------------------------------------------------------------

/** How long a folder's reviews are answered without walking again. */
export const REVIEWS_FRESH_MS = 30_000;

/** Found reviews kept by folder for `REVIEWS_FRESH_MS`; one walk at a time per folder, whoever asks. */
export class ReviewsCache {
	readonly #kept = new Map<
		string,
		{ readonly at: number; readonly found: Promise<{ reviews: ReviewFound[]; partial: boolean }> }
	>();
	readonly #now: () => number;
	constructor(now: () => number = Date.now) {
		this.#now = now;
	}

	reviews(
		folder: string,
		fresh: boolean,
		find: () => Promise<{ reviews: ReviewFound[]; partial: boolean }>,
	): Promise<{ reviews: ReviewFound[]; partial: boolean }> {
		const kept = this.#kept.get(folder);
		if (kept !== undefined && !fresh && this.#now() - kept.at < REVIEWS_FRESH_MS) return kept.found;
		const found = find();
		this.#kept.set(folder, { at: this.#now(), found });
		found.catch(() => this.#kept.delete(folder));
		// A handful of folders at most: drop the oldest.
		while (this.#kept.size > 16) this.#kept.delete(this.#kept.keys().next().value!);
		return found;
	}
}
