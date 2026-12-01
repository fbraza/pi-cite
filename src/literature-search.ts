import { evidenceResult } from "./evidence-output.ts";
import { LITERATURE_TOOL_METADATA } from "./tool-metadata.ts";
import { Type, type Static } from "typebox";
import { searchPubmed } from "./pubmed.ts";
import {
  compactPapersForDisplay,
  renderLiteratureSearchResult,
  type LiteratureSearchDisplayEvent,
  type LiteratureSearchDisplaySearch,
} from "./rendering.ts";
import { formatPaperText, normalizeDoi, unique, dedupeKeys } from "./shared.ts";
import { emitProgress, type TextToolUpdate } from "./tool-output.ts";
import { LITERATURE_SEARCH_OUTPUT, type LiteratureSearchOutput } from "./output-schemas.ts";
import type { PaperRecord } from "./types.ts";
import {
	getZoteroApiKey,
	markPapersWithZoteroOwnership,
	prepareZoteroOwnership,
	ZOTERO_DEFAULT_INDEX_CAP,
} from "./zotero.ts";

export const LITERATURE_SEARCH_PARAMS = Type.Object({
  pubmed_query: Type.String({
    description:
      "PubMed-ready query using PubMed syntax such as MeSH [mh], title/abstract [tiab], publication type [pt], substance [nm], and Boolean logic.",
  }),
  max_results: Type.Optional(
    Type.Number({ description: "Maximum results per provider (default 20)" }),
  ),
  date_from: Type.Optional(
    Type.String({ description: "PubMed publication start date as YYYY/MM/DD" }),
  ),
  date_to: Type.Optional(
    Type.String({ description: "PubMed publication end date as YYYY/MM/DD" }),
  ),
  publication_types: Type.Optional(
    Type.Array(Type.String({ description: "PubMed publication type" })),
  ),
  fetch_abstracts: Type.Optional(
    Type.Boolean({ description: "Whether PubMed should fetch abstracts (default true)" }),
  ),
});

export type LiteratureSearchParams = Static<typeof LITERATURE_SEARCH_PARAMS>;

export type LiteratureSearchResult = LiteratureSearchOutput & {
  searches: LiteratureSearchDisplaySearch[];
  events: LiteratureSearchDisplayEvent[];
};

function sourceList(paper: PaperRecord): string[] {
  return unique([
    ...(paper.sources ?? []),
    ...(paper.source ? paper.source.split(";") : []),
  ].map((source) => source.trim()).filter(Boolean));
}

function mergePapers(existing: PaperRecord, incoming: PaperRecord): PaperRecord {
  const sources = unique([...sourceList(existing), ...sourceList(incoming)]);
  return {
    ...incoming,
    ...existing,
    doi: normalizeDoi(existing.doi) ?? normalizeDoi(incoming.doi),
    pmid: existing.pmid ?? incoming.pmid,
    title: existing.title !== "Untitled" ? existing.title : incoming.title,
    abstract: existing.abstract ?? incoming.abstract,
    authors: unique([...(existing.authors ?? []), ...(incoming.authors ?? [])]),
    journal: existing.journal ?? incoming.journal,
    year: existing.year ?? incoming.year,
    publication_types: unique([
      ...(existing.publication_types ?? []),
      ...(incoming.publication_types ?? []),
    ]),
    mesh_terms: unique([...(existing.mesh_terms ?? []), ...(incoming.mesh_terms ?? [])]),
    source: sources.join(";"),
    sources,
  };
}

/**
 * Merge records that share any identity key. A record can bridge groups found earlier (a PMID-only
 * and a DOI-only record, then one carrying both): every group it matches is merged into the
 * earliest one, so one study is never counted twice. Order follows each group's first record.
 */
export function dedupeLiteraturePapers(papers: PaperRecord[]): PaperRecord[] {
  const merged: (PaperRecord | undefined)[] = [];
  const keyToIndex = new Map<string, number>();

  for (const paper of papers) {
    const keys = dedupeKeys(paper);
    const matches = [...new Set(keys.map((key) => keyToIndex.get(key)).filter((index) => index !== undefined))]
      .sort((a, b) => a - b);

    if (matches.length === 0) {
      const index = merged.length;
      const sources = sourceList(paper);
      merged.push({ ...paper, source: sources.join(";"), sources });
      for (const key of keys) keyToIndex.set(key, index);
      continue;
    }

    const [target, ...absorbed] = matches as [number, ...number[]];
    let record = merged[target]!;
    for (const index of absorbed) {
      record = mergePapers(record, merged[index]!);
      merged[index] = undefined;
    }
    record = mergePapers(record, paper);
    merged[target] = record;
    if (absorbed.length) {
      for (const [key, index] of keyToIndex) if (absorbed.includes(index)) keyToIndex.set(key, target);
    }
    for (const key of dedupeKeys(record)) keyToIndex.set(key, target);
  }

  return merged.filter((paper): paper is PaperRecord => paper !== undefined);
}

export async function searchLiterature(
  params: LiteratureSearchParams,
  signal?: AbortSignal,
  onUpdate?: TextToolUpdate,
): Promise<LiteratureSearchResult> {
  const maxResults = Math.min(
    200,
    Math.max(1, Math.floor(params.max_results ?? 20)),
  );

  const events: LiteratureSearchDisplayEvent[] = [{ phase: "start" }];
  const searches: LiteratureSearchDisplaySearch[] = [];
  const emitEvent = (text: string) => {
    emitProgress(onUpdate, text, { events: [...events] });
  };

  events.push({
    phase: "query_start",
    provider: "pubmed",
    query_index: 1,
    query: params.pubmed_query,
  });
  emitEvent("Searching PubMed...");

  const pubmed = await searchPubmed(
    {
      query: params.pubmed_query,
      max_results: maxResults,
      date_from: params.date_from,
      date_to: params.date_to,
      publication_types: params.publication_types,
      fetch_abstracts: params.fetch_abstracts,
    },
    signal,
    undefined,
  );

  const pubmedDisplayPapers = compactPapersForDisplay(pubmed.papers);
  searches.push({
    provider: "pubmed",
    query_index: 1,
    query: pubmed.query ?? params.pubmed_query,
    count: pubmed.count,
    papers: pubmedDisplayPapers,
  });
  events.push({
    phase: "query_results",
    provider: "pubmed",
    query_index: 1,
    query: pubmed.query ?? params.pubmed_query,
    count: pubmed.count,
  });
  emitEvent(`Found ${pubmed.count} PubMed ${pubmed.count === 1 ? "paper" : "papers"}.`);

  events.push({ phase: "dedupe" });
  emitEvent("Preparing results...");

  let papers = dedupeLiteraturePapers(pubmed.papers);

  const providers: LiteratureSearchResult["providers"] = {
    pubmed: {
      searched: true,
      count: pubmed.count,
      query: pubmed.query ?? params.pubmed_query,
      total: pubmed.total,
    },
  };

  // Zotero ownership check: when an API key is configured and PubMed returned
  // candidates, scan the user's library and flag which candidates they already
  // own. The library JSON is consumed inside the extension; only the resulting
  // in_zotero flag reaches the agent's context.
  const zoteroApiKey = getZoteroApiKey();
  if (zoteroApiKey && papers.length > 0) {
    try {
      events.push({ phase: "zotero_start" });
      emitEvent("Checking your Zotero library...");
      const ownership = await prepareZoteroOwnership({
        apiKey: zoteroApiKey,
        cap: ZOTERO_DEFAULT_INDEX_CAP,
        signal,
        onProgress: ({ items, total }) => {
          events.push({ phase: "zotero_progress", library_items: items, total });
          emitEvent(
            `Reading Zotero library... ${items}${total ? ` of ~${total}` : ""} items`,
          );
        },
      });
      // Beyond the scan cap a non-match proves nothing, so those papers stay unchecked.
      const complete = ownership.total === undefined || !Number.isFinite(ownership.total) || ownership.libraryItems >= ownership.total;
      const marked = markPapersWithZoteroOwnership(papers, ownership.index, complete);
      const matched = marked.filter((paper) => paper.in_zotero).length;
      papers = marked;
      providers.zotero = {
        searched: true,
        count: ownership.libraryItems,
        query: "ownership scan",
        total: ownership.total,
      };
      events.push({
        phase: "zotero_results",
        library_items: ownership.libraryItems,
        matched,
        total_candidates: papers.length,
      });
      emitEvent(
        `${matched} of ${papers.length} candidates already in your Zotero library.`,
      );
    } catch (error) {
      if (signal?.aborted) throw new Error("Request aborted");
      const message = error instanceof Error ? error.message : String(error);
      providers.zotero = { searched: false, reason: message };
      events.push({
        phase: "query_error",
        provider: "zotero",
        query_index: 0,
        query: "ownership scan",
        error: message,
      });
      emitEvent("Zotero check failed; continuing without ownership flags.");
    }
  } else if (zoteroApiKey) {
    providers.zotero = { searched: false, reason: "No PubMed candidates to check" };
  }

  if (signal?.aborted) throw new Error("Request aborted");
  events.push({ phase: "complete", count: papers.length });
  const zoteroMatched = papers.filter((paper) => paper.in_zotero).length;
  const zoteroNote =
    providers.zotero?.searched && zoteroMatched > 0
      ? ` (${zoteroMatched} already in Zotero)`
      : "";
  emitEvent(
    `Literature search complete: ${papers.length} PubMed ${papers.length === 1 ? "paper" : "papers"}${zoteroNote}.`,
  );

  return {
    count: papers.length,
    papers,
    providers,
    searches,
    events,
  };
}

export function createLiteratureSearchTool() {
  return {
    ...LITERATURE_TOOL_METADATA,
    name: "literature_search",
    label: "Literature Search",
    description:
      "Search PubMed and, when configured, flag papers already in Zotero. Accepts PubMed query syntax.",
    parameters: LITERATURE_SEARCH_PARAMS,
    outputSchema: LITERATURE_SEARCH_OUTPUT,
    async execute(
      _toolCallId: string,
      params: LiteratureSearchParams,
      signal?: AbortSignal,
      onUpdate?: TextToolUpdate,
    ) {
      const result = await searchLiterature(params, signal, onUpdate);
      const data: LiteratureSearchOutput = {
        count: result.count,
        papers: result.papers,
        providers: result.providers,
      };
      return evidenceResult(LITERATURE_SEARCH_OUTPUT, formatPaperText(result.papers), data, result, { signal });
    },
    renderResult(
      result: Parameters<typeof renderLiteratureSearchResult>[0],
      options: Parameters<typeof renderLiteratureSearchResult>[1],
      theme: Parameters<typeof renderLiteratureSearchResult>[2],
      context?: Parameters<typeof renderLiteratureSearchResult>[3],
    ) {
      return renderLiteratureSearchResult(result, options, theme, context);
    },
  };
}
