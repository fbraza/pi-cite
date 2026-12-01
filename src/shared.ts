import type { PaperRecord } from "./types.ts";
import { createRequestGate, retryDelayMs } from "./request-gate.ts";

const ncbiRequests = createRequestGate();

export const USER_AGENT = "research-skills-literature-tools/0.1 (+https://github.com/fbraza/research-skills)";

export function unique<T>(items: T[]): NonNullable<T>[] {
	return [...new Set(items.filter((item): item is NonNullable<T> => item !== undefined && item !== null && item !== ""))];
}

export function sleep(ms: number, signal?: AbortSignal): Promise<void> {
	return new Promise((resolve, reject) => {
		if (signal?.aborted) {
			reject(new Error("Request aborted"));
			return;
		}
		const timeout = setTimeout(() => {
			signal?.removeEventListener("abort", onAbort);
			resolve();
		}, ms);
		const onAbort = () => {
			clearTimeout(timeout);
			signal?.removeEventListener("abort", onAbort);
			reject(new Error("Request aborted"));
		};
		signal?.addEventListener("abort", onAbort, { once: true });
	});
}

const NAMED_ENTITIES: Record<string, string> = { lt: "<", gt: ">", amp: "&", quot: '"', apos: "'", nbsp: " " };

function decodeEntities(text: string): string {
	return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (entity, name: string) => {
		if (name[0] === "#") {
			const code = name[1] === "x" || name[1] === "X" ? Number.parseInt(name.slice(2), 16) : Number(name.slice(1));
			return Number.isInteger(code) && code >= 0 && code <= 0x10ffff ? String.fromCodePoint(code) : entity;
		}
		return NAMED_ENTITIES[name.toLowerCase()] ?? entity;
	});
}

/**
 * Text content of an XML/HTML fragment. Markup is removed before entities are decoded, in one
 * pass, so escaped text such as "ages &lt; 18 and scores &gt; 8" is never mistaken for a tag and
 * "&amp;lt;" stays "&lt;". CDATA content is literal text.
 */
export function htmlDecode(text: string): string {
	return text
		.split(/(<!\[CDATA\[[\s\S]*?\]\]>)/g)
		.map((part) => part.startsWith("<![CDATA[")
			? part.slice(9, -3)
			: decodeEntities(part.replace(/<[^>]+>/g, " ")))
		.join("")
		.replace(/\s+/g, " ")
		.trim();
}

export function normalizeDoi(raw?: string): string | undefined {
	if (!raw) return undefined;
	return raw
		.trim()
		.replace(/^doi:\s*/i, "")
		.replace(/^https?:\/\/(?:dx\.)?doi\.org\//i, "")
		.trim() || undefined;
}

export function normalizePmcid(raw?: string): string | undefined {
	if (!raw) return undefined;
	const cleaned = raw.trim().replace(/^pmcid?:\s*/i, "").toUpperCase();
	if (!cleaned) return undefined;
	const digits = cleaned.replace(/^PMC/, "").replace(/\D/g, "");
	if (!digits) return undefined;
	return `PMC${digits}`;
}

export function doiToUrl(doi?: string): string | undefined {
	const normalized = normalizeDoi(doi);
	return normalized ? `https://doi.org/${normalized}` : undefined;
}

export function pmcidToUrl(pmcid?: string): string | undefined {
	const normalized = normalizePmcid(pmcid);
	return normalized ? `https://www.ncbi.nlm.nih.gov/pmc/articles/${normalized}/` : undefined;
}

export function xmlDecode(text: string): string {
	return htmlDecode(text);
}

export function pickAll(regex: RegExp, text: string): string[] {
	const matches: string[] = [];
	for (const match of text.matchAll(regex)) {
		if (match[1]) matches.push(xmlDecode(match[1]));
	}
	return matches;
}

export function pickOne(regex: RegExp, text: string): string | undefined {
	const match = regex.exec(text);
	return match?.[1] ? xmlDecode(match[1]) : undefined;
}

/** Error text must not carry credentials. */
function redactUrl(url: URL): string {
	const copy = new URL(url);
	if (copy.searchParams.has("api_key")) copy.searchParams.set("api_key", "REDACTED");
	return copy.toString();
}

export async function fetchText(url: string, signal?: AbortSignal, headers?: Record<string, string>): Promise<string> {
	const parsed = new URL(url);
	const ncbi = parsed.hostname === "eutils.ncbi.nlm.nih.gov";
	const request = async () => {
		const response = await fetch(url, {
			headers: {
				"user-agent": USER_AGENT,
				accept: "application/json, text/xml, application/xml, text/html;q=0.9, */*;q=0.8",
				...headers,
			},
			signal,
			redirect: "follow",
		});
		if (ncbi) ncbiRequests.defer(retryDelayMs(response.headers.get("Retry-After")));
		if (!response.ok) {
			await response.body?.cancel().catch(() => {});
			throw new Error(`${response.status} ${response.statusText} for ${redactUrl(parsed)}`);
		}
		return await response.text();
	};
	// Shared pacing covers ESearch, EFetch, identifier lookups, and concurrent tool calls.
	return ncbi ? ncbiRequests.run(request, { signal, interval: parsed.searchParams.has("api_key") ? 120 : 350 }) : request();
}

export async function fetchJson<T>(url: string, signal?: AbortSignal, headers?: Record<string, string>): Promise<T> {
	const text = await fetchText(url, signal, headers);
	return JSON.parse(text) as T;
}

export function formatPaperText(papers: PaperRecord[]): string {
	return JSON.stringify(papers, null, 2);
}

export function normalizedTitle(title: string): string {
	return title
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, " ")
		.replace(/\s+/g, " ")
		.trim();
}

/**
 * Build the set of identity keys used to deduplicate papers across providers
 * and to match PubMed candidates against a Zotero ownership index. Keys cover
 * DOI, PMID, PMCID, and title-year so a paper is matched even when one source
 * is missing an identifier.
 */
export function dedupeKeys(paper: PaperRecord): string[] {
	const doi = normalizeDoi(paper.doi)?.toLowerCase();
	const pmcid = normalizePmcid(paper.pmcid)?.toUpperCase();
	const keys: (string | undefined)[] = [
		doi ? `doi:${doi}` : undefined,
		paper.pmid ? `pmid:${paper.pmid}` : undefined,
		pmcid ? `pmcid:${pmcid}` : undefined,
	];
	const title = normalizedTitle(paper.title);
	if (title && paper.year) keys.push(`title-year:${title}:${paper.year}`);
	return unique(keys);
}

/**
 * text.slice(0, end) that never ends between the two halves of a surrogate pair, so a cut never
 * leaves a lone surrogate. The result may be one UTF-16 unit shorter than `end`.
 */
export function sliceSafe(text: string, end: number): string {
	if (end <= 0) return "";
	if (end >= text.length) return text;
	const last = text.charCodeAt(end - 1);
	return last >= 0xd800 && last <= 0xdbff ? text.slice(0, end - 1) : text.slice(0, end);
}
