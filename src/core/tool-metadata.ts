/** Behaviour hints with the meaning of MCP tool annotations, which Pi uses too. */
export type ToolHints = {
  readOnlyHint: boolean;
  destructiveHint: boolean;
  idempotentHint: boolean;
  openWorldHint: boolean;
};

export const LITERATURE_TOOL_NAMES = [
  "literature_search", "pubmed_search", "zotero_search", "europe_pmc_fulltext", "literature_report",
  "literature_reviews", "literature_review_record",
] as const;
export type LiteratureToolName = (typeof LITERATURE_TOOL_NAMES)[number];

export const LITERATURE_ANNOTATIONS: ToolHints = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: true,
};

/** literature_report and literature_review_record write only inside a review folder and never reach the network. */
export const LITERATURE_REPORT_ANNOTATIONS: ToolHints = {
  readOnlyHint: false,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: false,
};

/** literature_reviews only reads review folders. */
export const LITERATURE_REVIEWS_ANNOTATIONS: ToolHints = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: false,
};
