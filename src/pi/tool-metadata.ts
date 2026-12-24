import type { ToolNamespace } from "@earendil-works/pi-coding-agent";

export const LITERATURE_NAMESPACE: ToolNamespace = {
  name: "literature",
  description: "Search literature and retrieve open-access evidence.",
  instructions: [
    "literature_search searches PubMed and optionally checks Zotero ownership; pubmed_search skips that ownership scan.",
    "Use PubMed-ready queries with MeSH, title/abstract, publication-type, and Boolean syntax.",
    "Search results are objects: use result.papers, not JSON.parse(result). Preserve identifiers and provider warnings when filtering.",
    "zotero_search is read-only and requires a configured Zotero API key.",
    "Retrieve Europe PMC full text only when requested by the user. Inspect status, provenance, missing_sections, and truncation; unavailable is normal fallback data, not an error.",
    "Submit at most two searches or selected full-text calls at a time; await Promise.allSettled to retain successes and warnings. Provider lanes share pacing/backoff within this loaded runtime, not across processes. The first literature_search reads the Zotero library; later ones reuse it until it changes.",
    "Final direct text is limited to 32 KiB UTF-8; large results include model_output.full_result_path for complete JSON. Read/copy that private temporary file for full evidence. Structured script results remain complete; save large sets with write, not store().",
    "Print only the evidence needed for the current task; codemode does not send unprinted data to the model.",
    "literature_report writes the review's report files to literature_review/<review_name>/outputs/ from screened papers (inline, or papers_path to a saved JSON such as search_results.json) and saves review.json beside them. Experiment details (cell lines, assays, models, endpoints, findings) are extracted from the abstracts unless you pass curated ones.",
    "literature_reviews lists the saved reviews and whether each is online as a Radius artifact; literature_review_record stores the result of publishing one. Without Radius, reviews stay local.",
  ].join("\n"),
};
