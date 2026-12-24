import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import test from "node:test";
import { toCsv } from "../src/core/report/csv.ts";
import { classifyExperimentType } from "../src/core/report/experiments.ts";
import { buildReport } from "../src/core/report/report.ts";
import { classifyEvidenceQuality, classifyStudyType } from "../src/core/report/synthesis.ts";
import { buildTableRows, rowsToMarkdown } from "../src/core/report/table.ts";
import { writeLiteratureReport } from "../src/core/report/write.ts";
import { withDirectory } from "./helpers.ts";

const paper = { pmid: "12345", doi: "10.1000/example", title: "Example paper", abstract: "Example abstract.", authors: ["Smith J"], year: "2024" };

test("table columns stay as the skill documents them", () => {
  const start = ["#", "PMID/DOI", "In Zotero", "Authors (year)", "Key Message", "Key Results", "Key Methods", "Study Type", "Evidence Quality"];
  const experiment = ["Experiment Type", "Model System", "Assay/Endpoint", "Finding Direction"];
  const end = ["DOI", "Access Link"];
  const columns = (...args: Parameters<typeof buildTableRows>) => Object.keys(buildTableRows(...args)[0]!);
  assert.deepEqual(columns([paper]), [...start, ...experiment, ...end]);
  assert.deepEqual(columns([{ ...paper, evidence_source: "PubMed abstract" }], [], true), [...start, ...experiment, ...end, "Evidence Source"]);
});

test("ownership shows Unknown, not No, for a paper that was never checked", () => {
  const rows = buildTableRows([{ in_zotero: true }, { in_zotero: false }, {}]);
  assert.deepEqual(rows.map(row => row["In Zotero"]), ["Yes", "No", "Unknown"]);
});

test("special characters keep Markdown and CSV cells in their columns", () => {
  const rows = buildTableRows([{ ...paper, pmcid: "PMC9", title: "A | B" }]);
  const line = rowsToMarkdown(rows).trimEnd().split("\n").at(-1)!;
  assert.equal(line.slice(2, -2).split(/(?<!\\) \| /).length, Object.keys(rows[0]!).length);
  assert.ok(line.includes("A \\| B"));
  assert.equal(toCsv([{ a: 'say "hi", ok', b: "line\nbreak", c: 3 }]), 'a,b,c\r\n"say ""hi"", ok","line\nbreak",3\r\n');
});

test("study type and evidence quality follow publication type before keywords", () => {
  for (const [input, type] of [
    [{ publication_types: ["Meta-Analysis"], abstract: "mice" }, "Systematic review / meta-analysis"],
    [{ publication_types: ["Randomized Controlled Trial"] }, "Randomized controlled trial"],
    [{ publication_types: ["Clinical Trial, Phase II"] }, "Clinical study"],
    [{ is_preprint: true, abstract: "in vivo" }, "Preprint"],
    [{ publication_types: ["Journal Article", "Preprint"], abstract: "in vivo" }, "Preprint"],
    [{ abstract: "mice and a cell line" }, "In vitro + in vivo"],
    [{ abstract: "CRISPR screen" }, "In vitro"],
  ] as const) assert.equal(classifyStudyType(input as never), type);
  for (const type of ["Journal Article", "Randomized Controlled Trial"]) {
    assert.equal(classifyEvidenceQuality({ publication_types: [type, "Preprint"], abstract: "mice" }), "Preliminary (preprint)");
  }
  assert.equal(classifyEvidenceQuality({ abstract: "xenograft" }), "Moderate");
  assert.equal(classifyExperimentType("HeLa cells"), "in_vitro");
  assert.equal(classifyExperimentType("βHeLaX imaging"), "unclassified", "Keywords match whole words only");
});

test("experiments are extracted per paper unless curated ones are given", () => {
  const abstract = "MCF-7 cells were transfected and MTT assays showed that knockdown significantly reduced growth in vitro. "
    + "In nude mice, xenograft tumor volume was significantly reduced after treatment in vivo.";
  // Without identifiers, experiments still reach their own paper.
  const extracted = buildReport({ papers: [{ title: "First", abstract }, { title: "Mice in vivo" }] });
  assert.deepEqual(extracted.synthesis.experiment_type_breakdown, { both: 1, in_vivo: 1 });
  const rows = extracted.files["paper_summary_table.csv"]!.split("\r\n");
  assert.match(rows[1]!, /,both,MCF-7,/);
  assert.match(rows[2]!, /,in_vivo,,/);

  const experiment = { ...extracted.experiments[0]!, pmid: paper.pmid, cell_lines: "Curated line" };
  const curated = buildReport({ papers: [paper], experiments: [experiment] });
  assert.match(curated.files["paper_summary_table.csv"]!, /,both,Curated line,/);
  assert.match(curated.files["experiment_extraction.csv"]!, /Curated line/);
  assert.equal(buildReport({ papers: [] }).files["experiment_extraction.csv"], undefined, "No papers, no files");
});

test("your review is the report, and the generated summary and table follow it as an appendix", () => {
  const markdown = (synthesis_markdown?: string) => buildReport({ papers: [paper], topic: "NLRP3", synthesis_markdown }).files["literature_report.md"]!;
  const written = markdown("# My review\n\nStudies agree that X [1].");
  assert.match(written, /^# My review\n\nStudies agree that X \[1\]\.\n\n---\n\n## Appendix: screened papers\n\nLiterature summary for[\s\S]*## Paper Summary Table/);
  assert.doesNotMatch(written, /# Literature Report/);
  for (const none of [markdown(), markdown("  \n ")]) assert.match(none, /^# Literature Report\n\nLiterature summary for[\s\S]*## Paper Summary Table/);
  assert.equal(JSON.parse(buildReport({ papers: [paper], synthesis_markdown: "Text." }).files["analysis_object.json"]).synthesis_markdown, "Text.");
});

test("the report writes its files and returns their paths, with no table for no papers", async () => {
  await withDirectory(async cwd => {
    const result = await writeLiteratureReport({ papers: [paper], topic: "NLRP3", output_dir: "review" }, { cwd });
    assert.deepEqual(Object.keys(result.files).sort(), ["analysis_object.json", "experiment_extraction.csv", "literature_report.md", "paper_summary_table.csv"]);
    for (const [name, path] of Object.entries(result.files)) assert.equal(path, join(cwd, "review", name));
    assert.match(await readFile(result.files["literature_report.md"], "utf8"), /NLRP3[\s\S]*Example paper/);
    assert.equal(JSON.parse(await readFile(result.files["analysis_object.json"], "utf8")).papers.length, 1);
    const empty = await writeLiteratureReport({ papers: [], output_dir: "empty" }, { cwd });
    assert.equal(empty.files["paper_summary_table.csv"], undefined);
  });
});

test("papers can come from a saved search, and invalid input writes nothing", async () => {
  await withDirectory(async cwd => {
    await writeFile(join(cwd, "search.json"), JSON.stringify({ searches: [], papers: [{ ...paper, in_zotero: true }] }));
    await writeFile(join(cwd, "bad.json"), JSON.stringify({ results: [] }));
    assert.equal((await writeLiteratureReport({ papers_path: "@search.json", output_dir: "review" }, { cwd })).rows, 1);
    const output_dir = "rejected";
    for (const [params, error] of [
      [{ papers_path: "bad.json" }, /must hold an array of paper records/],
      [{ papers_path: "missing.json" }, /Could not read papers from/],
      [{}, /exactly one of papers or papers_path/],
      [{ papers: [paper], papers_path: "search.json" }, /exactly one of papers or papers_path/],
      [{ papers: [paper], full_text_requested: true }, /Evidence provenance is required for PMID:12345/],
    ] as const) await assert.rejects(writeLiteratureReport({ ...params, output_dir } as never, { cwd }), error);
    await assert.rejects(writeLiteratureReport({ papers: [paper], output_dir }, {}), /absolute path/, "No working directory");
    assert.equal(existsSync(join(cwd, output_dir)), false);
  });
});
