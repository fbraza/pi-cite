import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { withFileMutationQueue } from "@earendil-works/pi-coding-agent";
import { Type, type Static } from "typebox";
import { Value } from "typebox/value";
import {
  EXPERIMENT_SCHEMA,
  LITERATURE_REPORT_OUTPUT,
  REPORT_PAPER_SCHEMA,
  type LiteratureReportOutput,
} from "./output-schemas.ts";
import { buildReport } from "./report/report.ts";
import type { Experiment, ReportPaper } from "./report/types.ts";
import { LITERATURE_NAMESPACE, LITERATURE_REPORT_ANNOTATIONS } from "./tool-metadata.ts";
import { structuredResult } from "./tool-output.ts";

export const LITERATURE_REPORT_PARAMS = Type.Object({
  output_dir: Type.String({
    description: "Review folder to write the report files to (created if missing; relative paths resolve from the working directory).",
  }),
  papers: Type.Optional(Type.Array(REPORT_PAPER_SCHEMA, {
    description: "Screened papers in report order. Give papers or papers_path, not both.",
  })),
  papers_path: Type.Optional(Type.String({
    description: "JSON file holding the papers: an array, or an object with a papers array such as the saved search_results.json.",
  })),
  topic: Type.Optional(Type.String({ description: "Review topic for the narrative heading." })),
  mode: Type.Optional(Type.Union([Type.Literal("general"), Type.Literal("preclinical")], {
    description: "general (default) or preclinical, which adds experiment columns and experiment_extraction.csv.",
  })),
  experiments: Type.Optional(Type.Array(EXPERIMENT_SCHEMA, {
    description: "Curated preclinical experiment records, matched to papers by PMID, then DOI. Omit to extract them from titles and abstracts.",
  })),
  full_text_requested: Type.Optional(Type.Boolean({
    description: "Adds the Evidence Source column; every paper must then carry evidence_source.",
  })),
});

export type LiteratureReportParams = Static<typeof LITERATURE_REPORT_PARAMS>;

const PAPERS = Type.Array(REPORT_PAPER_SCHEMA);

/** Models sometimes prefix paths with @, as in file mentions. */
function resolvePath(cwd: string, path: string): string {
  return resolve(cwd, path.startsWith("@") ? path.slice(1) : path);
}

async function loadPapers(params: LiteratureReportParams, cwd: string): Promise<ReportPaper[]> {
  if ((params.papers === undefined) === (params.papers_path === undefined)) {
    throw new Error("Give exactly one of papers or papers_path");
  }
  if (params.papers) return params.papers as ReportPaper[];
  const path = resolvePath(cwd, params.papers_path!);
  let data: unknown;
  try {
    data = JSON.parse(await readFile(path, "utf8"));
  } catch (error) {
    throw new Error(`Could not read papers from ${path}: ${error instanceof Error ? error.message : String(error)}`);
  }
  const papers = Array.isArray(data) ? data : (data as { papers?: unknown } | null)?.papers;
  if (!Value.Check(PAPERS, papers)) {
    throw new Error(`${path} must hold an array of paper records, or an object with a papers array`);
  }
  return papers as ReportPaper[];
}

/** Build every file first, so invalid input (such as missing evidence_source) writes nothing. */
export async function writeLiteratureReport(
  params: LiteratureReportParams,
  cwd: string,
  signal?: AbortSignal,
): Promise<LiteratureReportOutput> {
  const papers = await loadPapers(params, cwd);
  const report = buildReport({
    papers,
    topic: params.topic,
    mode: params.mode,
    experiments: params.experiments as Experiment[] | undefined,
    full_text_requested: params.full_text_requested,
  });
  if (signal?.aborted) throw new Error("Request aborted");
  const outputDir = resolvePath(cwd, params.output_dir);
  await mkdir(outputDir, { recursive: true });
  const files: Record<string, string> = {};
  for (const [name, content] of Object.entries(report.files)) {
    if (content === undefined) continue;
    const path = join(outputDir, name);
    await withFileMutationQueue(path, () => writeFile(path, content, { encoding: "utf8", signal }));
    files[name] = path;
  }
  return {
    output_dir: outputDir,
    files: files as LiteratureReportOutput["files"],
    rows: report.rows,
    synthesis: report.synthesis,
    ...(report.extraction ? { extraction: report.extraction } : {}),
  };
}

export function createLiteratureReportTool() {
  return {
    namespace: LITERATURE_NAMESPACE,
    annotations: LITERATURE_REPORT_ANNOTATIONS,
    name: "literature_report",
    label: "Literature Report",
    description:
      "Write the literature report for screened papers to a review folder: narrative summary (literature_report.md), per-paper summary table (Markdown and paper_summary_table.csv), analysis_object.json and, in preclinical mode, experiment_extraction.csv.",
    parameters: LITERATURE_REPORT_PARAMS,
    outputSchema: LITERATURE_REPORT_OUTPUT,
    async execute(
      _toolCallId: string,
      params: LiteratureReportParams,
      signal: AbortSignal | undefined,
      _onUpdate: unknown,
      ctx: { cwd: string },
    ) {
      const result = await writeLiteratureReport(params, ctx.cwd, signal);
      return structuredResult(LITERATURE_REPORT_OUTPUT, JSON.stringify(result, null, 2), result, {});
    },
  };
}
