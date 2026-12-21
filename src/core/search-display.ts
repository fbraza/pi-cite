/**
 * Host-neutral progress events and compact paper rows. Hosts decide how to draw them; the Pi
 * extension does so in the terminal.
 */
import type { PaperRecord } from "./types.ts";

export type CompactPaperForDisplay = {
  first_author: string;
  title: string;
  id: string;
  source: string;
  year?: number;
  journal?: string;
};

export type ProviderName = "pubmed" | "zotero";

export type LiteratureSearchDisplayEvent =
  | { phase: "start" }
  | {
      phase: "query_start";
      provider: ProviderName;
      query_index: number;
      query: string;
    }
  | {
      phase: "query_results";
      provider: ProviderName;
      query_index: number;
      query: string;
      count: number;
    }
  | {
      phase: "query_error";
      provider: ProviderName;
      query_index: number;
      query: string;
      error: string;
    }
  | { phase: "zotero_start" }
  | { phase: "zotero_progress"; library_items: number; total?: number }
  | {
      phase: "zotero_results";
      library_items: number;
      matched: number;
      total_candidates: number;
    }
  | { phase: "dedupe" }
  | { phase: "complete"; count: number };

export type LiteratureSearchDisplaySearch = {
  provider: ProviderName;
  query_index: number;
  query: string;
  count: number;
  papers: CompactPaperForDisplay[];
};

function authorSurname(author: string): string {
  const cleaned = author.trim();
  if (!cleaned) return "Unknown";
  const parts = cleaned.split(/\s+/);
  return parts.length > 1 ? parts[parts.length - 1] : cleaned;
}

export function firstAuthor(paper: PaperRecord): string {
  const authors = paper.authors ?? [];
  if (authors.length === 0) return "Unknown";
  return authorSurname(authors[0]);
}

export function authorRange(paper: PaperRecord): string {
  const authors = paper.authors ?? [];
  if (authors.length === 0) return "Unknown";
  if (authors.length === 1) return authorSurname(authors[0]);
  return `${authorSurname(authors[0])}→${authorSurname(authors[authors.length - 1])}`;
}

export function paperIdentifier(paper: PaperRecord): string {
  if (paper.doi) return `DOI:${paper.doi}`;
  if (paper.pmid) return `PMID:${paper.pmid}`;
  if (paper.pmcid) return `PMCID:${paper.pmcid}`;
  if (paper.zotero_key) return `Zotero:${paper.zotero_key}`;
  return "—";
}

export function sourceLabel(paper: PaperRecord): string {
  const sources = new Set(
    [
      ...(paper.sources ?? []),
      ...(paper.source ? paper.source.split(";") : []),
    ]
      .map((source) => source.trim())
      .filter(Boolean),
  );
  if (sources.has("zotero")) return "ZT";
  if (sources.has("pubmed")) return "PM";
  return "—";
}

export function compactPaperForDisplay(paper: PaperRecord): CompactPaperForDisplay {
  return {
    first_author: firstAuthor(paper),
    title: paper.title,
    id: paperIdentifier(paper),
    source: sourceLabel(paper),
    year: paper.year,
    journal: paper.journal,
  };
}

export function compactPapersForDisplay(papers: PaperRecord[]): CompactPaperForDisplay[] {
  return papers.map(compactPaperForDisplay);
}
