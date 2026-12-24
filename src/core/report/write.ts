import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { Type, type Static } from "typebox";
import { Value } from "typebox/value";
import {
  EXPERIMENT_SCHEMA,
  REPORT_PAPER_SCHEMA,
  type LiteratureReportOutput,
} from "../output-schemas.ts";
import { resolveBaseDir, resolvePath } from "./paths.ts";
import { buildReport } from "./report.ts";
import { openReview, saveReport } from "./review.ts";
import type { Experiment, ReportPaper } from "./types.ts";

export const LITERATURE_REPORT_PARAMS = Type.Object({
  review_name: Type.Optional(Type.String({
    description: "3 to 7 lowercase words joined by underscores that sum up the search, such as nlrp3_inhibition_alzheimers_mouse_models. The files go to <base_dir>/literature_review/<review_name>/outputs/ and the same name updates the same review.",
  })),
  base_dir: Type.Optional(Type.String({
    description: "Project folder that holds literature_review/ (default: the working directory; relative paths resolve from it).",
  })),
  queries: Type.Optional(Type.Array(Type.String(), { description: "The PubMed queries behind the review, kept in review.json." })),
  output_dir: Type.Optional(Type.String({
    description: "Deprecated: use review_name. A folder to write the report files to, with no review.json.",
  })),
  papers: Type.Optional(Type.Array(REPORT_PAPER_SCHEMA, {
    description: "Screened papers in report order. Give papers or papers_path, not both.",
  })),
  papers_path: Type.Optional(Type.String({
    description: "JSON file holding the papers: an array, or an object with a papers array such as the saved search_results.json.",
  })),
  topic: Type.Optional(Type.String({ description: "Review topic for the narrative heading." })),
  synthesis_markdown: Type.Optional(Type.String({
    description: "The review itself, written by you from the abstracts or excerpts you read: Markdown with numbered citations [1, 2] that match the table's # column; where studies agree and contradict each other, what is untested, hypotheses. It goes under a Synthesis heading between the generated summary and the table. Without it the report is only the generated counts and the table.",
  })),
  experiments: Type.Optional(Type.Array(EXPERIMENT_SCHEMA, {
    description: "Curated experiment records (cell lines, assays, models, endpoints, findings), matched to papers by PMID, then DOI. Omit to extract them from titles and abstracts.",
  })),
  full_text_requested: Type.Optional(Type.Boolean({
    description: "Adds the Evidence Source column; every paper must then carry evidence_source.",
  })),
});

export type LiteratureReportParams = Static<typeof LITERATURE_REPORT_PARAMS>;

const PAPERS = Type.Array(REPORT_PAPER_SCHEMA);

async function loadPapers(params: LiteratureReportParams, cwd: string | undefined): Promise<ReportPaper[]> {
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

export type WriteReportContext = {
  /** Folder that relative paths resolve from; without one, paths must be absolute. */
  cwd?: string;
  signal?: AbortSignal;
  /** Wraps each file's write, for hosts that queue writes to one path. */
  withFile?: (path: string, write: () => Promise<void>) => Promise<void>;
};

/** Build every file first, so invalid input (such as missing evidence_source) writes nothing. */
export async function writeLiteratureReport(
  params: LiteratureReportParams,
  { cwd, signal, withFile = (_path, write) => write() }: WriteReportContext,
): Promise<LiteratureReportOutput> {
  const papers = await loadPapers(params, cwd);
  const report = buildReport({
    papers,
    topic: params.topic,
    synthesis_markdown: params.synthesis_markdown,
    experiments: params.experiments as Experiment[] | undefined,
    full_text_requested: params.full_text_requested,
  });
  if (signal?.aborted) throw new Error("Request aborted");
  const { review_name: name, output_dir: legacyDir } = params;
  if ((name === undefined) === (legacyDir === undefined)) throw new Error("Give review_name (or, deprecated, output_dir), not both");
  const review = name === undefined ? undefined : await openReview(resolveBaseDir(cwd, params.base_dir), name);
  const outputDir = review ? join(review.folder, "outputs") : resolvePath(cwd, legacyDir!);
  await mkdir(outputDir, { recursive: true });
  const files: Record<string, string> = {};
  for (const [file, content] of Object.entries(report.files)) {
    if (content === undefined) continue;
    const path = join(outputDir, file);
    await withFile(path, () => writeFile(path, content, { encoding: "utf8", signal }));
    files[file] = path;
  }
  const saved = review && await saveReport(review, {
    topic: params.topic ?? review.name.replaceAll("_", " "),
    queries: params.queries ?? [],
    paper_count: papers.length,
    files: Object.keys(files).map(file => `outputs/${file}`),
  });
  return {
    output_dir: outputDir,
    files: files as LiteratureReportOutput["files"],
    rows: report.rows,
    synthesis: report.synthesis,
    extraction: report.extraction,
    ...(saved ? { review: saved } : {}),
  };
}
