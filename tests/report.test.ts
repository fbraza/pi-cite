import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { toCsv } from "../src/core/report/csv.ts";
import { extractAllExperiments } from "../src/core/report/experiments.ts";
import { buildReport } from "../src/core/report/report.ts";
import { buildTableRows, truncate } from "../src/core/report/table.ts";
import { classifyEvidenceQuality, classifyStudyType } from "../src/core/report/synthesis.ts";
import { createLiteratureReportTool } from "../src/pi/tools.ts";

const paper = () => ({
  pmid: "12345",
  doi: "10.1000/example",
  title: "Example paper",
  abstract: "Example abstract.",
  authors: ["Smith J"],
  year: "2024",
});

const generalHeaders = [
  "#", "PMID/DOI", "In Zotero", "Authors (year)", "Key Message", "Key Results", "Key Methods",
  "Study Type", "Evidence Quality", "DOI", "Access Link",
];

async function withDirectory(run: (directory: string) => Promise<void>) {
  const directory = await mkdtemp(join(tmpdir(), "pi-cite-report-"));
  try {
    await run(directory);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

function runTool(params: Record<string, unknown>, cwd: string) {
  return createLiteratureReportTool().execute("report", params as never, undefined, undefined, { cwd });
}

test("literature table default headers remain exactly backward compatible", () => {
  assert.deepEqual(Object.keys(buildTableRows([paper()])[0]!), generalHeaders);
  assert.deepEqual(Object.keys(buildTableRows([paper()], [], "preclinical")[0]!), [
    ...generalHeaders.slice(0, -2),
    "Experiment Type", "Model System", "Assay/Endpoint", "Finding Direction",
    "DOI", "Access Link",
  ]);
});

test("full-text opt-in appends explicit evidence provenance", () => {
  const rows = buildTableRows([{ ...paper(), evidence_source: "Europe PMC OA full-text excerpt" }], [], "general", true);
  assert.deepEqual(Object.keys(rows[0]!), [...generalHeaders, "Evidence Source"]);
  assert.equal(rows[0]!["Evidence Source"], "Europe PMC OA full-text excerpt");
});

test("full-text opt-in fails clearly when evidence provenance is missing", () => {
  assert.throws(
    () => buildTableRows([paper()], [], "general", true),
    /Evidence provenance is required for PMID:12345.*set evidence_source explicitly for every paper/,
  );
});

test("exports preserve default tables and carry opt-in provenance through markdown, CSV and analysis JSON", () => {
  const plain = buildReport({ papers: [paper()] });
  assert.deepEqual(Object.keys(plain.files), ["literature_report.md", "analysis_object.json", "paper_summary_table.csv"]);
  assert.equal(plain.files["paper_summary_table.csv"]!.split("\r\n")[0], generalHeaders.join(","));
  assert.doesNotMatch(plain.files["literature_report.md"], /Evidence Source/);
  assert.match(plain.files["literature_report.md"], /^# Literature Report\n\nLiterature synthesis\.\n/);

  const withSource = buildReport({ papers: [{ ...paper(), evidence_source: "Europe PMC OA full-text excerpt" }], full_text_requested: true });
  const [header, row] = withSource.files["paper_summary_table.csv"]!.split("\r\n");
  assert.equal(header, [...generalHeaders, "Evidence Source"].join(","));
  assert.ok(row!.endsWith(",Europe PMC OA full-text excerpt"));
  assert.equal(JSON.parse(withSource.files["analysis_object.json"]).table_rows[0]["Evidence Source"], "Europe PMC OA full-text excerpt");
  assert.match(withSource.files["literature_report.md"], /\| Evidence Source \|/);
});

test("an empty paper set produces a report and analysis but no table CSV", () => {
  const result = buildReport({ papers: [] });
  assert.equal(result.rows, 0);
  assert.equal(result.files["paper_summary_table.csv"], undefined);
  assert.match(result.files["literature_report.md"], /_No papers available\._/);
});

test("preclinical extraction classifies abstracts and builds populated and empty CSVs", () => {
  const { experiments, counts } = extractAllExperiments([{ ...paper(), abstract: "In vitro macrophages showed increased cytokine production." }]);
  assert.equal(experiments[0]!.experiment_type, "in_vitro");
  assert.equal(experiments[0]!.pmid, "12345");
  assert.deepEqual(counts, { processed: 1, in_vitro: 1, in_vivo: 0, both: 0, unclassified: 0 });
  // List-valued authors are joined, not written as a Python list literal.
  assert.match(toCsv(experiments).split("\r\n")[1]!, /^12345,10\.1000\/example,Example paper,Smith J,,in_vitro,/);
  assert.deepEqual(extractAllExperiments([]).experiments, []);
  assert.equal(toCsv([]), "");
});

test("preclinical reports extract experiments unless they are supplied", () => {
  const abstract = "MCF-7 cells were transfected and viability (MTT) assays showed that knockdown significantly reduced growth in vitro. "
    + "In nude mice, xenograft tumor volume was significantly reduced after treatment in vivo.";
  const extracted = buildReport({ papers: [{ ...paper(), abstract }], mode: "preclinical" });
  assert.equal(extracted.experiments?.[0]?.experiment_type, "both");
  assert.equal(extracted.experiments?.[0]?.cell_lines, "MCF-7");
  assert.ok(extracted.files["experiment_extraction.csv"]);
  assert.deepEqual(extracted.synthesis.experiment_type_breakdown, { both: 1 });
  assert.match(extracted.files["paper_summary_table.csv"]!, /,both,MCF-7,/);

  const supplied = buildReport({ papers: [paper()], mode: "preclinical", experiments: [] });
  assert.deepEqual(supplied.experiments, []);
  assert.equal(supplied.files["experiment_extraction.csv"], "");
  assert.equal(buildReport({ papers: [paper()] }).experiments, undefined);
});

test("study type and evidence quality follow the original precedence", () => {
  assert.equal(classifyStudyType({ publication_types: ["Meta-Analysis"] }), "Systematic review / meta-analysis");
  assert.equal(classifyStudyType({ publication_types: ["Randomized Controlled Trial"] }), "Randomized controlled trial");
  assert.equal(classifyStudyType({ publication_types: ["Clinical Trial, Phase II"] }), "Clinical study");
  assert.equal(classifyStudyType({ is_preprint: true, abstract: "in vivo" }), "Preprint");
  assert.equal(classifyStudyType({ abstract: "mice and a cell line" }), "In vitro + in vivo");
  assert.equal(classifyStudyType({ abstract: "CRISPR screen" }), "In vitro");
  assert.equal(classifyEvidenceQuality({ is_preprint: true }), "Preliminary (preprint)");
  assert.equal(classifyEvidenceQuality({ abstract: "xenograft" }), "Moderate");
});

test("CSV quoting and truncation match Python's csv module and slicing", () => {
  assert.equal(toCsv([{ a: 'say "hi", ok', b: "line\nbreak", c: 3 }]), 'a,b,c\r\n"say ""hi"", ok","line\nbreak",3\r\n');
  assert.equal(toCsv([{ only: "" }]), 'only\r\n""\r\n');
  assert.equal(truncate("  a \t b  "), "a b");
  const emoji = "✨".repeat(200);
  assert.equal(Array.from(truncate(emoji)).length, 160);
  assert.ok(truncate(emoji).endsWith("…"));
});

test("literature_report writes every report file into output_dir and returns their paths", async () => {
  await withDirectory(async (cwd) => {
    const result = await runTool({ papers: [paper()], topic: "NLRP3", output_dir: "review", mode: "preclinical" }, cwd);
    const data = result.structuredContent;
    const outputDir = join(cwd, "review");
    assert.equal(data.output_dir, outputDir);
    assert.deepEqual(Object.keys(data.files).sort(), ["analysis_object.json", "experiment_extraction.csv", "literature_report.md", "paper_summary_table.csv"]);
    for (const path of Object.values(data.files)) assert.ok(path.startsWith(outputDir) && existsSync(path), path);
    assert.match(await readFile(data.files["literature_report.md"], "utf8"), /Literature synthesis for \*\*NLRP3\*\*\./);
    assert.equal(JSON.parse(await readFile(data.files["analysis_object.json"], "utf8")).mode, "preclinical");
    assert.equal(data.rows, 1);
    assert.deepEqual(data.synthesis.year_range, [2024, 2024]);
    assert.deepEqual(data.extraction, { processed: 1, in_vitro: 0, in_vivo: 0, both: 0, unclassified: 1 });
    assert.deepEqual(JSON.parse(result.content[0]!.text), data);
  });
});

test("literature_report reads papers from a saved search result and accepts search records as they are", async () => {
  await withDirectory(async (cwd) => {
    const record = { ...paper(), year: 2024, source: "pubmed", sources: ["pubmed"], mesh_terms: [], in_zotero: true, zotero_key: "Z1" };
    await writeFile(join(cwd, "search_results.json"), JSON.stringify({ searches: [], failures: [], papers: [record] }));
    await writeFile(join(cwd, "papers.json"), JSON.stringify([record]));
    for (const papers_path of ["search_results.json", "@papers.json"]) {
      const { structuredContent } = await runTool({ papers_path, output_dir: `out-${papers_path.length}` }, cwd);
      assert.match(await readFile(structuredContent.files["paper_summary_table.csv"]!, "utf8"), /,Yes,/);
    }
    await writeFile(join(cwd, "bad.json"), JSON.stringify({ results: [] }));
    await assert.rejects(runTool({ papers_path: "bad.json", output_dir: "bad" }, cwd), /must hold an array of paper records/);
    await assert.rejects(runTool({ papers_path: "missing.json", output_dir: "bad" }, cwd), /Could not read papers from/);
    await assert.rejects(runTool({ output_dir: "bad" }, cwd), /exactly one of papers or papers_path/);
    await assert.rejects(runTool({ papers: [paper()], papers_path: "papers.json", output_dir: "bad" }, cwd), /exactly one of papers or papers_path/);
    assert.equal(existsSync(join(cwd, "bad")), false);
  });
});

test("literature_report writes nothing when evidence provenance is missing", async () => {
  await withDirectory(async (cwd) => {
    await assert.rejects(
      runTool({ papers: [paper()], output_dir: "review", full_text_requested: true }, cwd),
      /Evidence provenance is required for PMID:12345/,
    );
    assert.equal(existsSync(join(cwd, "review")), false);
  });
});
