import { createRequestGate, retryDelayMs } from "./request-gate.ts";
import { Type, type Static } from "typebox";
import type { CallContext, ZoteroCredentials } from "./context.ts";
import type { ZoteroSearchOutput } from "./output-schemas.ts";
import type { PaperRecord } from "./types.ts";
import {
	USER_AGENT,
	dedupeKeys,
	normalizeDoi,
	normalizePmcid,
} from "./shared.ts";

export const ZOTERO_API_BASE = "https://api.zotero.org";
export const ZOTERO_API_VERSION = "3";
export const ZOTERO_MAX_LIMIT = 100;
export const ZOTERO_DEFAULT_INDEX_CAP = 2000;

export const ZOTERO_SEARCH_PARAMS = Type.Object({
	query: Type.String({
		description: "Quick-search query for the Zotero library (title/creators/year, plus full text when qmode=everything).",
	}),
	max_results: Type.Optional(
		Type.Number({ description: "Maximum results to return (default 25, max 100)" }),
	),
	qmode: Type.Optional(
		Type.Union([Type.Literal("everything"), Type.Literal("titleCreatorYear")], {
			description: "Quick-search mode (default everything, which includes indexed full text).",
		}),
	),
	item_type: Type.Optional(
		Type.String({ description: "Filter by Zotero item type, e.g. journalArticle" }),
	),
});

export type ZoteroSearchParams = Static<typeof ZOTERO_SEARCH_PARAMS>;

// Search, access checks, and ownership scans share one lane and backoff deadline.
const zoteroRequests = createRequestGate();

function updateBackoffFromResponse(response: Response): void {
	zoteroRequests.defer(Math.max(
		retryDelayMs(response.headers.get("Backoff")),
		retryDelayMs(response.headers.get("Retry-After")),
	));
}

export type ZoteroFetchOptions = {
	apiKey: string;
	/** Ask only for changes since this library version: `data` is undefined when there are none. */
	unlessVersion?: string;
};

export async function zoteroFetch<T>(
	url: string,
	{ apiKey, unlessVersion }: ZoteroFetchOptions,
	signal?: AbortSignal,
): Promise<{ data: T; response: Response }> {
	return zoteroRequests.run(async () => {
		const headers: Record<string, string> = {
			"Zotero-API-Key": apiKey,
			"Zotero-API-Version": ZOTERO_API_VERSION,
			"user-agent": USER_AGENT,
			accept: "application/json",
			...(unlessVersion === undefined ? {} : { "If-Modified-Since-Version": unlessVersion }),
		};
		const response = await fetch(url, {
			headers,
			signal,
			redirect: "follow",
		});
		updateBackoffFromResponse(response);
		if (response.status === 304) return { data: undefined as T, response };
		if (!response.ok) {
			// The body is not quoted: it can echo request details, and the message reaches results
			// (providers.zotero.reason). The status and path are enough to diagnose the failure.
			await response.body?.cancel().catch(() => {});
			const status = [response.status, response.statusText].filter(Boolean).join(" ");
			throw new Error(`Zotero API ${status} for ${new URL(url).pathname}`);
		}
		const data = (await response.json()) as T;
		return { data, response };
	}, { signal });
}

export type ZoteroLibrary = { type: "user" | "group"; id: string };

function libraryPrefix(library: ZoteroLibrary): string {
	return library.type === "user"
		? `${ZOTERO_API_BASE}/users/${library.id}`
		: `${ZOTERO_API_BASE}/groups/${library.id}`;
}

export type ZoteroKeyInfo = {
	userID?: number;
	username?: string;
	access?: {
		user?: { library?: boolean; files?: boolean; notes?: boolean; write?: boolean };
		groups?: unknown;
	};
};

export async function verifyZoteroAccess(apiKey: string, signal?: AbortSignal): Promise<ZoteroKeyInfo> {
	const { data } = await zoteroFetch<ZoteroKeyInfo>(`${ZOTERO_API_BASE}/keys/current`, { apiKey }, signal);
	return data;
}

export async function resolveZoteroContext(
	{ apiKey, library, groupId, userId: configuredUserId }: ZoteroCredentials,
	signal?: AbortSignal,
): Promise<{ apiKey: string; library: ZoteroLibrary; keyInfo: ZoteroKeyInfo }> {
	const keyInfo = await verifyZoteroAccess(apiKey, signal);
	if (library === "group") {
		if (!groupId) {
			throw new Error("ZOTERO_GROUP_ID is required when ZOTERO_LIBRARY=group");
		}
		return { apiKey, library: { type: "group", id: groupId }, keyInfo };
	}
	const userId = configuredUserId ?? (keyInfo.userID ? String(keyInfo.userID) : undefined);
	if (!userId) {
		throw new Error("Could not determine Zotero user ID; set ZOTERO_USER_ID");
	}
	return { apiKey, library: { type: "user", id: userId }, keyInfo };
}

export type ZoteroCreator = {
	creatorType?: string;
	firstName?: string;
	lastName?: string;
	name?: string;
};

export type ZoteroItem = {
	key: string;
	version: number;
	library?: { type?: string; id?: number };
	meta?: { creatorSummary?: string; parsedDate?: string; numChildren?: number };
	data: {
		key: string;
		itemType: string;
		title?: string;
		abstractNote?: string;
		creators?: ZoteroCreator[];
		publicationTitle?: string;
		date?: string;
		DOI?: string;
		url?: string;
		extra?: string;
		tags?: Array<{ tag?: string } | string>;
		[k: string]: unknown;
	};
};

function parsePmidFromExtra(extra?: string): string | undefined {
	if (!extra) return undefined;
	const match = extra.match(/PMID:\s*(\d+)/i);
	return match?.[1] || undefined;
}

function parsePmcidFromExtra(extra?: string): string | undefined {
	if (!extra) return undefined;
	const match = extra.match(/PMC\s*\d+/i);
	return match ? normalizePmcid(match[0]) : undefined;
}

function yearFromDate(date?: string, parsedDate?: string): number | undefined {
	const source = parsedDate || date;
	if (!source) return undefined;
	const match = String(source).match(/\b(\d{4})\b/);
	return match ? Number(match[1]) : undefined;
}

function creatorToAuthor(creator: ZoteroCreator): string | undefined {
	if (creator.name) return creator.name.trim() || undefined;
	const first = (creator.firstName || "").trim();
	const last = (creator.lastName || "").trim();
	const name = [first, last].filter(Boolean).join(" ").trim();
	return name || undefined;
}

export function zoteroItemToPaperRecord(item: ZoteroItem): PaperRecord {
	const d = item.data;
	const doi = normalizeDoi(typeof d.DOI === "string" ? d.DOI : undefined);
	const extra = typeof d.extra === "string" ? d.extra : undefined;
	const pmid = parsePmidFromExtra(extra);
	const pmcid = parsePmcidFromExtra(extra);
	const authors = (d.creators ?? [])
		.map(creatorToAuthor)
		.filter((author): author is string => Boolean(author));
	const abstract = d.abstractNote?.trim() || undefined;
	return {
		title: d.title || "Untitled",
		abstract,
		doi,
		pmid,
		pmcid,
		authors,
		journal: d.publicationTitle || undefined,
		year: yearFromDate(d.date, item.meta?.parsedDate),
		source: "zotero",
		in_zotero: true,
		zotero_key: item.key,
	};
}

/**
 * The `rel="next"` page of a Link header. The key goes with every page request, so only pages on
 * the Zotero API itself are followed; any other link ends the scan.
 */
function parseNextLink(linkHeader: string | null): string | undefined {
	const next = linkHeader?.match(/<([^>]+)>;\s*rel=["']next["']/i)?.[1];
	if (!next) return undefined;
	try {
		const url = new URL(next);
		return url.origin === ZOTERO_API_BASE ? url.toString() : undefined;
	} catch {
		return undefined;
	}
}

export type ZoteroTopItemsResult = {
	items: ZoteroItem[];
	total: number;
	next?: string;
	/** The library's version, which every change to it raises. */
	version?: string;
};

export async function fetchZoteroTopItems(
	{
		apiKey,
		library,
		limit,
		start,
		sort,
		direction,
		signal,
	}: {
		apiKey: string;
		library: ZoteroLibrary;
		limit?: number;
		start?: number;
		sort?: string;
		direction?: string;
		signal?: AbortSignal;
	},
): Promise<ZoteroTopItemsResult> {
	const url = new URL(`${libraryPrefix(library)}/items/top`);
	url.searchParams.set("limit", String(Math.min(ZOTERO_MAX_LIMIT, Math.max(1, limit ?? ZOTERO_MAX_LIMIT))));
	if (start) url.searchParams.set("start", String(start));
	if (sort) url.searchParams.set("sort", sort);
	if (direction) url.searchParams.set("direction", direction);
	const { data, response } = await zoteroFetch<ZoteroItem[]>(url.toString(), { apiKey }, signal);
	const total = Number(response.headers.get("Total-Results") ?? data.length);
	const next = parseNextLink(response.headers.get("Link"));
	return { items: data, total, next, version: response.headers.get("Last-Modified-Version") ?? undefined };
}

export type ZoteroOwnershipIndex = Map<string, string>;

export function buildZoteroOwnershipIndex(items: ZoteroItem[]): ZoteroOwnershipIndex {
	const index: ZoteroOwnershipIndex = new Map();
	for (const item of items) {
		const paper = zoteroItemToPaperRecord(item);
		if (!paper.zotero_key) continue;
		for (const key of dedupeKeys(paper)) {
			if (!index.has(key)) index.set(key, paper.zotero_key);
		}
	}
	return index;
}

/**
 * Fetch the user's top-level library items (excluding child attachments/notes)
 * and build a dedupe-key -> Zotero item key index used to flag PubMed papers
 * the user already owns. The library JSON is consumed here in code and never
 * reaches the agent's context; only the resulting in_zotero flag does.
 */
export async function fetchAllZoteroTopItems({
	apiKey,
	library,
	cap,
	signal,
	onProgress,
}: {
	apiKey: string;
	library: ZoteroLibrary;
	cap?: number;
	signal?: AbortSignal;
	onProgress?: (info: { items: number; total?: number }) => void;
}): Promise<{ items: ZoteroItem[]; total?: number; version?: string }> {
	const max = Math.max(1, cap ?? ZOTERO_DEFAULT_INDEX_CAP);
	const all: ZoteroItem[] = [];
	let total: number | undefined;
	let next: string | undefined;

	const first = await fetchZoteroTopItems({
		apiKey,
		library,
		limit: ZOTERO_MAX_LIMIT,
		start: 0,
		sort: "dateModified",
		direction: "desc",
		signal,
	});
	total = first.total;
	all.push(...first.items);
	next = first.next;
	onProgress?.({ items: all.length, total });

	while (next && all.length < max) {
		const { data, response } = await zoteroFetch<ZoteroItem[]>(next, { apiKey }, signal);
		all.push(...data);
		next = parseNextLink(response.headers.get("Link"));
		onProgress?.({ items: all.length, total });
		if (data.length === 0) break;
	}

	return { items: all.slice(0, max), total, version: first.version };
}

export type ZoteroOwnershipResult = {
	index: ZoteroOwnershipIndex;
	library: ZoteroLibrary;
	libraryItems: number;
	total?: number;
	version?: string;
};

async function scanZoteroOwnership({
	credentials,
	onProgress,
}: {
	credentials: ZoteroCredentials;
	onProgress: OwnershipProgress;
}): Promise<ZoteroOwnershipResult> {
	const ctx = await resolveZoteroContext(credentials);
	const { items, total, version } = await fetchAllZoteroTopItems({ apiKey: ctx.apiKey, library: ctx.library, onProgress });
	const index = buildZoteroOwnershipIndex(items);
	return { index, library: ctx.library, libraryItems: items.length, total, version };
}

async function isCurrent({ library, version }: ZoteroOwnershipResult, apiKey: string, signal?: AbortSignal): Promise<boolean> {
	if (version === undefined) return false;
	const url = `${libraryPrefix(library)}/items/top?limit=1&format=keys`;
	const { response } = await zoteroFetch<undefined>(url, { apiKey, unlessVersion: version }, signal);
	return response.status === 304;
}

/** Settles with the promise, or rejects as soon as the caller cancels; the promise itself goes on. */
function unlessAborted<T>(promise: Promise<T>, signal?: AbortSignal): Promise<T> {
	if (!signal) return promise;
	return new Promise((resolve, reject) => {
		const onAbort = () => reject(new Error("Request aborted"));
		if (signal.aborted) return onAbort();
		signal.addEventListener("abort", onAbort, { once: true });
		promise.then(resolve, reject).finally(() => signal.removeEventListener("abort", onAbort));
	});
}

type OwnershipProgress = (info: { items: number; total?: number }) => void;
type OwnershipScan = { result: Promise<ZoteroOwnershipResult>; listeners: Set<OwnershipProgress> };

/** The last scan of each library, running or done. */
const ownershipScans = new Map<string, OwnershipScan>();

/**
 * Which papers the user owns. Reading a library takes seconds per hundred items, so concurrent calls
 * share one scan, and later calls reuse it after asking Zotero whether the library changed. A
 * cancelled caller leaves the scan running for the others.
 */
export async function prepareZoteroOwnership({
	credentials,
	signal,
	onProgress,
}: {
	credentials: ZoteroCredentials;
	signal?: AbortSignal;
	onProgress?: OwnershipProgress;
}): Promise<ZoteroOwnershipResult> {
	const key = JSON.stringify([credentials.apiKey, credentials.library, credentials.groupId, credentials.userId]);
	const follow = async (scan: OwnershipScan) => {
		if (onProgress) scan.listeners.add(onProgress);
		try {
			return await unlessAborted(scan.result, signal);
		} finally {
			if (onProgress) scan.listeners.delete(onProgress);
		}
	};
	const known = ownershipScans.get(key);
	if (known) {
		const result = await follow(known);
		if (await isCurrent(result, credentials.apiKey, signal)) return result;
		// Several callers can see the change; the first replaces the scan and the others join it.
		if (ownershipScans.get(key) === known) ownershipScans.delete(key);
	}
	let scan = ownershipScans.get(key);
	if (!scan) {
		const listeners = new Set<OwnershipProgress>();
		const result = scanZoteroOwnership({ credentials, onProgress: (info) => listeners.forEach((listener) => listener(info)) });
		scan = { result, listeners };
		ownershipScans.set(key, scan);
		const started = scan;
		result.catch(() => {
			if (ownershipScans.get(key) === started) ownershipScans.delete(key);
		});
	}
	return follow(scan);
}

/**
 * Mark each candidate with in_zotero (and zotero_key) when it matches the ownership index.
 * When the scan covered the whole library, non-matches get in_zotero: false ("checked, not
 * owned"). After a partial scan they keep in_zotero absent ("not known"), since the paper may sit
 * beyond the scanned items.
 */
export function markPapersWithZoteroOwnership(
	papers: PaperRecord[],
	index: ZoteroOwnershipIndex,
	completeScan = true,
): PaperRecord[] {
	return papers.map((paper) => {
		for (const key of dedupeKeys(paper)) {
			const zoteroKey = index.get(key);
			if (zoteroKey) return { ...paper, in_zotero: true, zotero_key: zoteroKey };
		}
		return completeScan ? { ...paper, in_zotero: false } : paper;
	});
}

export type ZoteroSearchResult = Omit<ZoteroSearchOutput, "query">;

export async function searchZotero(
	params: ZoteroSearchParams,
	{ signal, onProgress, credentials }: CallContext = {},
): Promise<ZoteroSearchResult> {
	if (!credentials?.zotero) {
		throw new Error("ZOTERO_API_KEY is not set; cannot search the Zotero library");
	}
	const ctx = await resolveZoteroContext(credentials.zotero, signal);
	const maxResults = Math.min(
		ZOTERO_MAX_LIMIT,
		Math.max(1, Math.floor(params.max_results ?? 25)),
	);
	const url = new URL(`${libraryPrefix(ctx.library)}/items/top`);
	url.searchParams.set("q", params.query);
	url.searchParams.set("qmode", params.qmode ?? "everything");
	url.searchParams.set("limit", String(maxResults));
	if (params.item_type) url.searchParams.set("itemType", params.item_type);
	url.searchParams.set("sort", "dateModified");
	url.searchParams.set("direction", "desc");
	onProgress?.(`Searching Zotero library for: ${params.query}`);
	const { data, response } = await zoteroFetch<ZoteroItem[]>(url.toString(), { apiKey: ctx.apiKey }, signal);
	const papers = data.map(zoteroItemToPaperRecord);
	const total = Number(response.headers.get("Total-Results") ?? papers.length);
	return { count: papers.length, papers, total };
}
