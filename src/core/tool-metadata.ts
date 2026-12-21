/** Behaviour hints with the meaning of MCP tool annotations, which Pi uses too. */
export type ToolHints = {
  readOnlyHint: boolean;
  destructiveHint: boolean;
  idempotentHint: boolean;
  openWorldHint: boolean;
};

export const LITERATURE_TOOL_NAMES = [
  "literature_search", "pubmed_search", "zotero_search", "europe_pmc_fulltext", "literature_report",
] as const;
export type LiteratureToolName = (typeof LITERATURE_TOOL_NAMES)[number];

export const LITERATURE_ANNOTATIONS: ToolHints = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: true,
};

/** literature_report writes only its own report files into output_dir and never reaches the network. */
export const LITERATURE_REPORT_ANNOTATIONS: ToolHints = {
  readOnlyHint: false,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: false,
};
