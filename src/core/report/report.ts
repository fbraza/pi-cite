/**
 * The literature report, formerly the skill's export_all.py. This builds every file's contents
 * without touching the filesystem; the literature_report tool writes them. The former pickle is
 * analysis_object.json.
 */
import { toCsv } from "./csv.ts";
import { countExperiments, extractAllExperiments, type ExtractionCounts } from "./experiments.ts";
import { synthesizeLiterature, type Synthesis } from "./synthesis.ts";
import { buildTableRows, rowsToMarkdown } from "./table.ts";
import type { Experiment, ReportPaper } from "./types.ts";

export type ReportParams = {
  papers: readonly ReportPaper[];
  topic?: string;
  synthesis_markdown?: string;
  experiments?: readonly Experiment[];
  full_text_requested?: boolean;
};

export type ReportFiles = {
  "literature_report.md": string;
  "analysis_object.json": string;
  "paper_summary_table.csv"?: string;
  "experiment_extraction.csv"?: string;
};

export type ReportResult = {
  files: ReportFiles;
  rows: number;
  synthesis: Synthesis;
  experiments: Experiment[];
  extraction: ExtractionCounts;
};

export function buildReport(params: ReportParams): ReportResult {
  const topic = params.topic ?? "";
  const fullTextRequested = params.full_text_requested ?? false;

  // Every paper gets experiment details: extracted from its abstract unless curated records are supplied.
  const extracted = params.experiments === undefined ? extractAllExperiments(params.papers) : undefined;
  const experiments = extracted ? extracted.experiments : [...params.experiments!];

  // Build rows first: a missing evidence_source fails before any file content is produced.
  // Extracted records line up with the papers; curated ones are matched by PMID, then DOI.
  const rows = buildTableRows(params.papers, experiments, fullTextRequested, extracted !== undefined);
  const synthesis = synthesizeLiterature(params.papers, experiments, topic);
  const written = params.synthesis_markdown?.trim();

  const files: ReportFiles = {
    "literature_report.md": written
      ? `${written}\n\n---\n\n## Appendix: screened papers\n\n${synthesis.narrative_markdown}\n\n${rowsToMarkdown(rows)}`
      : `# Literature Report\n\n${synthesis.narrative_markdown}\n\n${rowsToMarkdown(rows)}`,
    "analysis_object.json": JSON.stringify({ topic, papers: params.papers, experiments, synthesis, synthesis_markdown: written, table_rows: rows }, null, 2),
  };
  // Like write_csv, no table files are produced for an empty paper set.
  if (rows.length) files["paper_summary_table.csv"] = toCsv(rows);
  if (experiments.length) files["experiment_extraction.csv"] = toCsv(experiments);

  return { files, rows: rows.length, synthesis, experiments, extraction: extracted?.counts ?? countExperiments(experiments) };
}
