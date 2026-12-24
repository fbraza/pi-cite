/**
 * The literature tools, once, for every host. A host adds how calls arrive, credentials, progress and presentation;
 * names, schemas, descriptions and behaviour live here.
 */
import type { Static, TSchema } from "typebox";
import type { CallContext } from "./context.ts";
import { EUROPE_PMC_FULLTEXT_PARAMS, fetchEuropePmcFulltext } from "./europe-pmc.ts";
import { LITERATURE_SEARCH_PARAMS, searchLiterature } from "./literature-search.ts";
import {
  EUROPE_PMC_OUTPUT,
  LITERATURE_REPORT_OUTPUT,
  LITERATURE_REVIEW_RECORD_OUTPUT,
  LITERATURE_REVIEWS_OUTPUT,
  LITERATURE_SEARCH_OUTPUT,
  PUBMED_SEARCH_OUTPUT,
  ZOTERO_SEARCH_OUTPUT,
} from "./output-schemas.ts";
import { PUBMED_SEARCH_PARAMS, searchPubmed } from "./pubmed.ts";
import {
  listLiteratureReviews,
  LITERATURE_REVIEW_RECORD_PARAMS,
  LITERATURE_REVIEWS_PARAMS,
  recordLiteratureReview,
} from "./report/review-tools.ts";
import { LITERATURE_REPORT_PARAMS, writeLiteratureReport, type WriteReportContext } from "./report/write.ts";
import { formatPaperText } from "./shared.ts";
import {
  LITERATURE_ANNOTATIONS,
  LITERATURE_REPORT_ANNOTATIONS,
  LITERATURE_REVIEWS_ANNOTATIONS,
  type LiteratureToolName,
  type ToolHints,
} from "./tool-metadata.ts";
import { searchZotero, ZOTERO_SEARCH_PARAMS } from "./zotero.ts";

export type ToolContext = CallContext & Pick<WriteReportContext, "cwd" | "withFile">;

export type ToolRun<TData, TDetails> = {
  /** Structured output matching outputSchema. */
  data: TData;
  /** The same evidence as text for a model. */
  text: string;
  /** Display-only extras, such as search events. */
  details: TDetails;
};

export type LiteratureTool<
  TParams extends TSchema = TSchema,
  TOutput extends TSchema = TSchema,
  TDetails extends Record<string, unknown> = Record<string, unknown>,
> = {
  name: LiteratureToolName;
  label: string;
  description: string;
  parameters: TParams;
  outputSchema: TOutput;
  annotations: ToolHints;
  run(params: Static<TParams>, context: ToolContext): Promise<ToolRun<Static<TOutput>, TDetails>>;
};

/** Checks a definition while keeping its exact parameter, output and details types. */
function defineTool<TParams extends TSchema, TOutput extends TSchema, TDetails extends Record<string, unknown>>(
  tool: LiteratureTool<TParams, TOutput, TDetails>,
): LiteratureTool<TParams, TOutput, TDetails> {
  return tool;
}

export const literatureSearchTool = defineTool({
  name: "literature_search",
  label: "Literature Search",
  description: "Search PubMed and, when configured, flag papers already in Zotero. Accepts PubMed query syntax.",
  parameters: LITERATURE_SEARCH_PARAMS,
  outputSchema: LITERATURE_SEARCH_OUTPUT,
  annotations: LITERATURE_ANNOTATIONS,
  async run(params, context) {
    const result = await searchLiterature(params, context);
    const { count, papers, providers } = result;
    return { data: { count, papers, providers }, text: formatPaperText(papers), details: result };
  },
});

export const pubmedSearchTool = defineTool({
  name: "pubmed_search",
  label: "PubMed Search",
  description: "Search PubMed for paper metadata and optional abstracts.",
  parameters: PUBMED_SEARCH_PARAMS,
  outputSchema: PUBMED_SEARCH_OUTPUT,
  annotations: LITERATURE_ANNOTATIONS,
  async run(params, context) {
    const result = await searchPubmed(params, context);
    return { data: result, text: formatPaperText(result.papers), details: result };
  },
});

export const zoteroSearchTool = defineTool({
  name: "zotero_search",
  label: "Zotero Search",
  description: "Search your Zotero library for owned paper metadata and abstracts.",
  parameters: ZOTERO_SEARCH_PARAMS,
  outputSchema: ZOTERO_SEARCH_OUTPUT,
  annotations: LITERATURE_ANNOTATIONS,
  async run(params, context) {
    const result = await searchZotero(params, context);
    return { data: { ...result, query: params.query }, text: formatPaperText(result.papers), details: result };
  },
});

export const europePmcFulltextTool = defineTool({
  name: "europe_pmc_fulltext",
  label: "Europe PMC Full Text",
  description:
    "Retrieve bounded Europe PMC open-access excerpts by DOI, PMID, or PMCID, with provenance and availability.",
  parameters: EUROPE_PMC_FULLTEXT_PARAMS,
  outputSchema: EUROPE_PMC_OUTPUT,
  annotations: LITERATURE_ANNOTATIONS,
  async run(params, context) {
    const result = await fetchEuropePmcFulltext(params, context);
    return { data: result, text: JSON.stringify(result, null, 2), details: result };
  },
});

export const literatureReportTool = defineTool({
  name: "literature_report",
  label: "Literature Report",
  description:
    "Write the literature report for screened papers to literature_review/<review_name>/outputs/: narrative summary (literature_report.md), per-paper summary table (Markdown and paper_summary_table.csv), analysis_object.json and, in preclinical mode, experiment_extraction.csv. Also saves review.json, which tracks whether the report is online as a Radius artifact.",
  parameters: LITERATURE_REPORT_PARAMS,
  outputSchema: LITERATURE_REPORT_OUTPUT,
  annotations: LITERATURE_REPORT_ANNOTATIONS,
  async run(params, context) {
    const result = await writeLiteratureReport(params, context);
    return { data: result, text: JSON.stringify(result, null, 2), details: {} };
  },
});

export const literatureReviewsTool = defineTool({
  name: "literature_reviews",
  label: "Literature Reviews",
  description:
    "List the saved reviews in literature_review/ with their paper count and whether the report is online as a Radius artifact (pending, online, failed or expired). Use unsynced to find reviews that still need publishing.",
  parameters: LITERATURE_REVIEWS_PARAMS,
  outputSchema: LITERATURE_REVIEWS_OUTPUT,
  annotations: LITERATURE_REVIEWS_ANNOTATIONS,
  async run(params, context) {
    const result = await listLiteratureReviews(params, context.cwd);
    return { data: result, text: JSON.stringify(result, null, 2), details: {} };
  },
});

export const literatureReviewRecordTool = defineTool({
  name: "literature_review_record",
  label: "Record Literature Review Upload",
  description:
    "Record the result of publishing a review's report as a Radius artifact: online with its id, url and version, or failed with the error. Updates review.json and the .INFO note. This tool never uploads anything itself.",
  parameters: LITERATURE_REVIEW_RECORD_PARAMS,
  outputSchema: LITERATURE_REVIEW_RECORD_OUTPUT,
  annotations: LITERATURE_REPORT_ANNOTATIONS,
  async run(params, context) {
    const result = await recordLiteratureReview(params, context.cwd);
    return { data: result, text: JSON.stringify(result, null, 2), details: {} };
  },
});

/** Every tool, in the order hosts list them. */
export const literatureTools = [
  literatureSearchTool,
  pubmedSearchTool,
  zoteroSearchTool,
  europePmcFulltextTool,
  literatureReportTool,
  literatureReviewsTool,
  literatureReviewRecordTool,
] as const;
