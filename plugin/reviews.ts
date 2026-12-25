// What the pane reads of pi-cite's files: a review's review.json and the papers of its search_results.json. Read
// defensively, since people can edit them; anything that doesn't look right is left out, never guessed.

export type ArtifactStatus = "pending" | "online" | "failed";
/** What a review shows as: its stored status, or "expired" once an online artifact is past its expiry. */
export type ReviewStatus = ArtifactStatus | "expired";

export type Review = {
	readonly name: string;
	readonly topic: string;
	readonly paperCount: number;
	readonly updatedAt: string;
	readonly queries: readonly string[];
	readonly artifact: {
		readonly status: ArtifactStatus;
		readonly url?: string;
		readonly version?: number;
		readonly expiresAt?: string;
		readonly error?: string;
	};
};

export type Paper = {
	readonly pmid?: string;
	readonly title: string;
	readonly authors: readonly string[];
	readonly journal?: string;
	readonly year?: number;
	readonly inZotero?: boolean;
	readonly inPmc: boolean;
	readonly types: readonly string[];
};

type Json = Record<string, unknown>;

function isRecord(value: unknown): value is Json {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

function text(value: unknown): string | undefined {
	return typeof value === "string" && value !== "" ? value : undefined;
}

function texts(value: unknown): string[] {
	return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];
}

function parseJson(source: string): unknown {
	try {
		return JSON.parse(source);
	} catch {
		return undefined;
	}
}

const STATUSES: readonly string[] = ["pending", "online", "failed"];

/** A review from the text of its review.json; `undefined` when it isn't one. */
export function parseReview(source: string): Review | undefined {
	const json = parseJson(source);
	if (!isRecord(json) || !isRecord(json.artifact)) return undefined;
	const { artifact } = json;
	const name = text(json.name);
	const status = text(artifact.status);
	if (name === undefined || status === undefined || !STATUSES.includes(status)) return undefined;
	return {
		name,
		topic: text(json.topic) ?? name,
		paperCount: typeof json.paper_count === "number" ? json.paper_count : 0,
		updatedAt: text(json.updated_at) ?? "",
		queries: texts(json.queries),
		artifact: {
			status: status as ArtifactStatus,
			url: text(artifact.url),
			version: typeof artifact.version === "number" ? artifact.version : undefined,
			expiresAt: text(artifact.expires_at),
			error: text(artifact.error),
		},
	};
}

export function reviewStatus(review: Review, now: Date): ReviewStatus {
	const { status, expiresAt } = review.artifact;
	return status === "online" && expiresAt !== undefined && Date.parse(expiresAt) <= now.getTime() ? "expired" : status;
}

/** A paper record's card fields; `undefined` for one with no title. Hand-edited records are read loosely: a numeric
 * PMID or year, authors as one "; "-separated string. */
export function paperOf(item: unknown): Paper | undefined {
	if (!isRecord(item)) return undefined;
	const title = text(item.title);
	if (title === undefined) return undefined;
	const pmid = typeof item.pmid === "number" ? String(item.pmid) : text(item.pmid);
	const year = typeof item.year === "number" ? item.year : Number.parseInt(text(item.year) ?? "", 10);
	const authors = typeof item.authors === "string" ? item.authors.split(/;\s*/).filter(Boolean) : texts(item.authors);
	return {
		pmid,
		title,
		authors,
		journal: text(item.journal),
		year: Number.isFinite(year) ? year : undefined,
		inZotero: typeof item.in_zotero === "boolean" ? item.in_zotero : undefined,
		inPmc: text(item.pmcid) !== undefined,
		types: texts(item.publication_types),
	};
}

/** The papers of a parsed search_results.json or analysis_object.json (`{ papers }`) or a bare array of papers;
 * `undefined` when it is neither. */
export function papersOf(json: unknown): Paper[] | undefined {
	const list = Array.isArray(json) ? json : isRecord(json) ? json.papers : undefined;
	if (!Array.isArray(list)) return undefined;
	return list.flatMap((item) => paperOf(item) ?? []);
}

/** The papers of a search_results.json's text (see `papersOf`). */
export function parsePapers(source: string): Paper[] | undefined {
	return papersOf(parseJson(source));
}
