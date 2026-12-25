// What the server reads of pi-cite's files (`library.ts` on a stand-in for a machine's files, over a real temporary
// folder): finding reviews by one native listing and, where the machine can't list, by a bounded walk; a review's
// papers read once per version of the file and handed out a page at a time; and parsing review.json and papers.
import assert from "node:assert/strict";
import { mkdir, mkdtemp, readdir, readFile, realpath, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { afterEach, beforeEach, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import {
	findReviews,
	type MachineFiles,
	PAPERS_FILE_MAX,
	PaperCache,
	pageOf,
	REVIEWS_FRESH_MS,
	ReviewsCache,
	SKIPPED,
} from "../library.ts";
import { parsePapers, parseReview, reviewStatus } from "../reviews.ts";

const review = (name: string, updated_at: string, artifact: object = { status: "pending" }) =>
	JSON.stringify({
		schema_version: 1,
		name,
		topic: `Topic of ${name}`,
		queries: ["q"],
		paper_count: 2,
		files: [],
		created_at: updated_at,
		updated_at,
		artifact,
	});

let root: string;
beforeEach(async () => {
	root = await realpath(await mkdtemp(join(tmpdir(), "pi-cite-")));
});
afterEach(() => rm(root, { recursive: true, force: true }));

async function put(path: string, text: string) {
	await mkdir(join(root, path, ".."), { recursive: true });
	await writeFile(join(root, path), text);
}

type Calls = { listFiles: number; listDir: number; fileInfo: number; readTextFile: number };

/** The machine's files as pi-env answers them, on the real disk; `native: false` is a daemon without listFiles. */
function machine(native = true): MachineFiles & { calls: Calls } {
	const calls: Calls = { listFiles: 0, listDir: 0, fileInfo: 0, readTextFile: 0 };
	const facts = async (path: string) => {
		const s = await stat(path);
		const kind = s.isDirectory() ? ("directory" as const) : ("file" as const);
		return { name: path.slice(path.lastIndexOf("/") + 1), path, kind, size: s.size, mtimeMs: s.mtimeMs };
	};
	const fail = (error: unknown) =>
		({
			ok: false,
			error: {
				code: (error as NodeJS.ErrnoException).code === "ENOENT" ? "not_found" : "unknown",
				message: String(error),
			},
		}) as const;
	const files: MachineFiles & { calls: Calls } = {
		calls,
		listDir: async (path) => {
			calls.listDir++;
			try {
				return { ok: true, value: await Promise.all((await readdir(path)).map((name) => facts(join(path, name)))) };
			} catch (error) {
				return fail(error);
			}
		},
		fileInfo: async (path) => {
			calls.fileInfo++;
			try {
				return { ok: true, value: await facts(path) };
			} catch (error) {
				return fail(error);
			}
		},
		readTextFile: async (path) => {
			calls.readTextFile++;
			try {
				return { ok: true, value: await readFile(path, "utf8") };
			} catch (error) {
				return fail(error);
			}
		},
	};
	if (native)
		files.listFiles = async (path, options) => {
			calls.listFiles++;
			const entries: { path: string; kind: string }[] = [];
			const walk = async (dir: string) => {
				for (const name of (await readdir(dir)).sort()) {
					if ((options.hidden === false && name.startsWith(".")) || options.exclude?.includes(name)) continue;
					const full = join(dir, name);
					const isDir = (await stat(full)).isDirectory();
					entries.push({ path: relative(path, full), kind: isDir ? "directory" : "file" });
					if (isDir) await walk(full);
				}
			};
			await walk(path);
			return { ok: true, value: { entries, truncated: false } };
		};
	return files;
}

async function project() {
	await put("results/literature_review/a_b_c/review.json", review("a_b_c", "2026-01-01"));
	await put("results/sub/deeper/literature_review/d_e_f/review.json", review("d_e_f", "2026-03-01"));
	await put("literature_review/g_h_i/review.json", review("g_h_i", "2026-02-01"));
	await put("literature_review/broken_one/review.json", "{");
	await mkdir(join(root, "literature_review/empty_folder"), { recursive: true });
	await put("node_modules/x/literature_review/j_k_l/review.json", review("j_k_l", "2026-04-01"));
	await put(".hidden/literature_review/m_n_o/review.json", review("m_n_o", "2026-04-01"));
}

const EXPECTED = [
	["d_e_f", "results/sub/deeper"],
	["g_h_i", ""],
	["a_b_c", "results"],
];

it("finds every review below a folder in one listing, newest first, saying where each lives", async () => {
	await project();
	const files = machine();
	const { reviews, partial } = await findReviews(files, root, context);
	assert.deepEqual(
		reviews.map((entry) => [entry.review.name, entry.where]),
		EXPECTED,
	);
	assert.equal(partial, false);
	assert.equal(files.calls.listFiles, 1, "one listing");
	assert.equal(files.calls.listDir, 0, "no walk");
	assert.equal(reviews[2]?.folder, join(root, "results/literature_review/a_b_c"));
	assert.ok(SKIPPED.includes("node_modules"));
});

it("walks the folders where the machine can't list, a few at a time, and finds the same", async () => {
	await project();
	const files = machine(false);
	const { reviews } = await findReviews(files, root, context);
	assert.deepEqual(
		reviews.map((entry) => [entry.review.name, entry.where]),
		EXPECTED,
	);
	assert.ok(files.calls.listDir > 0);
});

it("reads the reviews of a folder that is a literature_review folder or a review folder itself", async () => {
	await project();
	const files = machine();
	assert.deepEqual(
		(await findReviews(files, join(root, "literature_review"), context)).reviews.map((entry) => [
			entry.review.name,
			entry.where,
		]),
		[["g_h_i", ""]],
	);
	assert.deepEqual(
		(await findReviews(files, join(root, "results/literature_review/a_b_c"), context)).reviews.map(
			(entry) => entry.folder,
		),
		[join(root, "results/literature_review/a_b_c")],
	);
	assert.equal(files.calls.listFiles, 0, "no listing needed");
});

it("finds no reviews in a folder without literature_review", async () => {
	await put("a/b.txt", "x");
	assert.deepEqual(await findReviews(machine(), root, context), { reviews: [], partial: false });
});

it("keeps a review's long texts within the contract's bounds", async () => {
	await put(
		"literature_review/a_b_c/review.json",
		JSON.stringify({
			...JSON.parse(review("a_b_c", "2026-01-01")),
			queries: ["x".repeat(5000)],
			topic: "t".repeat(3000),
		}),
	);
	const [found] = (await findReviews(machine(), root, context)).reviews;
	assert.equal(found?.review.queries[0]?.length, 4000);
	assert.equal(found?.review.topic.length, 2000);
	assert.equal("url" in (found?.review.artifact ?? {}), false, "no key without a value");
});

const papers = (count: number) =>
	JSON.stringify({
		searches: [],
		papers: Array.from({ length: count }, (_, at) => ({
			pmid: String(at + 1),
			title: `Paper ${at + 1}`,
			abstract: "A long abstract. ".repeat(100),
			authors: ["A", "B", "C", "D", "E", "F"],
			year: 2020,
			pmcid: at % 2 === 0 ? `PMC${at}` : undefined,
			publication_types: ["Journal Article", "Review", "Other"],
		})),
	});

it("reads a review's papers once and hands them out a page at a time, as slim cards", async () => {
	const folder = join(root, "literature_review/a_b_c");
	await put("literature_review/a_b_c/outputs/search_results.json", papers(508));
	const files = machine();
	const cache = new PaperCache();
	const first = pageOf(await cache.cards(files, folder, context), 0, 25);
	assert.equal(first.kind, "papers");
	assert.equal(first.total, 508);
	assert.deepEqual(first.papers.map((paper) => paper.title).slice(0, 2), ["Paper 1", "Paper 2"]);
	assert.equal(first.papers[0]?.authors.length, 4, "the first authors only");
	assert.equal(first.papers[0]?.types.length, 2);
	assert.equal("abstract" in (first.papers[0] ?? {}), false, "no abstract on the wire");
	const last = pageOf(await cache.cards(files, folder, context), 500, 25);
	assert.deepEqual(
		last.papers.map((paper) => paper.title),
		["Paper 501", "Paper 502", "Paper 503", "Paper 504", "Paper 505", "Paper 506", "Paper 507", "Paper 508"],
	);
	assert.equal(files.calls.readTextFile, 1, "read once");
	// A changed file is read again.
	await new Promise((resolve) => setTimeout(resolve, 15));
	await put("literature_review/a_b_c/outputs/search_results.json", papers(3));
	assert.equal(pageOf(await cache.cards(files, folder, context), 0, 25).total, 3);
	assert.equal(files.calls.readTextFile, 2);
});

it("falls back to analysis_object.json's papers, and says none or too large", async () => {
	const folder = join(root, "literature_review/a_b_c");
	const files = machine();
	assert.deepEqual(pageOf(await new PaperCache().cards(files, folder, context), 0, 25), {
		kind: "none",
		total: 0,
		papers: [],
	});
	await put(
		"literature_review/a_b_c/outputs/analysis_object.json",
		JSON.stringify({ topic: "x", papers: [{ title: "A", pmid: 7 }] }),
	);
	const page = pageOf(await new PaperCache().cards(files, folder, context), 0, 25);
	assert.deepEqual([page.total, page.papers[0]?.pmid], [1, "7"]);
	const huge: MachineFiles = {
		...files,
		fileInfo: async (path) => ({
			ok: true,
			value: { name: "x", path, kind: "file", size: PAPERS_FILE_MAX + 1, mtimeMs: 0 },
		}),
	};
	assert.equal((await new PaperCache().cards(huge, folder, context)).kind, "tooLarge");
});

it("answers a folder's reviews from its cache for a while, one walk at a time", async () => {
	let now = 0;
	let walks = 0;
	const cache = new ReviewsCache(() => now);
	const find = async () => {
		walks++;
		return { reviews: [], partial: false };
	};
	await Promise.all([cache.reviews("/p", false, find), cache.reviews("/p", false, find)]);
	assert.equal(walks, 1, "one walk for two asks at once");
	now = REVIEWS_FRESH_MS - 1;
	await cache.reviews("/p", false, find);
	assert.equal(walks, 1);
	await cache.reviews("/p", true, find);
	assert.equal(walks, 2, "fresh walks again");
	now += REVIEWS_FRESH_MS;
	await cache.reviews("/p", false, find);
	assert.equal(walks, 3, "stale walks again");
});

it("reads a review.json, and nothing that is not one", () => {
	const parsed = parseReview(
		review("a_b_c", "2026-01-01", {
			status: "online",
			url: "https://r/a",
			version: 2,
			expires_at: "2000-01-01T00:00:00Z",
		}),
	);
	assert.deepEqual(
		[parsed?.name, parsed?.paperCount, parsed?.artifact.url, parsed?.artifact.version],
		["a_b_c", 2, "https://r/a", 2],
	);
	assert.equal(reviewStatus(parsed!, new Date("2026-06-01")), "expired");
	assert.equal(reviewStatus(parsed!, new Date("1999-01-01")), "online");
	for (const bad of ["not json", "[]", "{}", JSON.stringify({ name: "x", artifact: { status: "weird" } })]) {
		assert.equal(parseReview(bad), undefined, bad);
	}
});

it("reads the papers of a search_results.json or a bare array, leaving out what has no title", () => {
	const paper = {
		pmid: 1,
		title: "A",
		authors: "Smith J; Doe K",
		year: "2024",
		in_zotero: true,
		pmcid: "PMC1",
		publication_types: ["Review"],
	};
	const [first] = parsePapers(JSON.stringify({ searches: [], papers: [paper, { pmid: "2" }, 3] }))!;
	assert.deepEqual(
		[first?.pmid, first?.title, first?.authors, first?.inZotero, first?.inPmc, first?.year],
		["1", "A", ["Smith J", "Doe K"], true, true, 2024],
	);
	assert.equal(parsePapers(JSON.stringify([paper]))?.length, 1);
	assert.equal(parsePapers("{}"), undefined);
});
