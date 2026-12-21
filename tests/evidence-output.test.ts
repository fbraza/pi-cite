import assert from "node:assert/strict";
import { promises as fs } from "node:fs";
import test from "node:test";
import { EUROPE_PMC_OUTPUT, LITERATURE_SEARCH_OUTPUT, PUBMED_SEARCH_OUTPUT, type EuropePmcResult, type PaperRecord } from "../src/core/output-schemas.ts";
import { evidenceResult, MAX_MODEL_OUTPUT_BYTES } from "../src/pi/evidence-output.ts";
import { withDirectory } from "./helpers.ts";

const paper = (extra: Partial<PaperRecord> = {}): PaperRecord => ({ title: "Paper", pmid: "1000", doi: "10.1000/x", abstract: "Immune evidence 🧪 界. ".repeat(3000), ...extra });
const providers = { pubmed: { searched: true as const, count: 1, query: "q" }, zotero: { searched: false as const, reason: "Rate limited" } };
const textOf = (result: { content: { text: string }[] }) => result.content.map(block => block.text).join("");
const readJson = async (path: string) => JSON.parse(await fs.readFile(path, "utf8"));

test("small evidence is passed on whole, with provider warnings", async () => {
  await withDirectory(async artifactRoot => {
    const papers = [paper({ abstract: "Short." })];
    const text = JSON.stringify(papers);
    const result = await evidenceResult(LITERATURE_SEARCH_OUTPUT, text, { count: 1, papers, providers }, {}, { artifactRoot });
    assert.equal(result.content[0]!.text, text);
    assert.match(result.content[1]!.text, /zotero: Rate limited/);
    assert.deepEqual(await fs.readdir(artifactRoot), []);
  });
});

test("large evidence becomes a labelled preview and a complete private file", async () => {
  await withDirectory(async artifactRoot => {
    const papers = Array.from({ length: 12 }, () => paper());
    const data = { count: 12, papers, providers };
    const result = await evidenceResult(LITERATURE_SEARCH_OUTPUT, JSON.stringify(papers), data, {}, { artifactRoot });
    assert.ok(Buffer.byteLength(textOf(result)) <= MAX_MODEL_OUTPUT_BYTES);
    const preview = JSON.parse(textOf(result));
    assert.deepEqual([preview.model_output.truncated, preview.model_output.total_papers], [true, 12]);
    assert.equal(preview.model_output.shown_papers, preview.paper_previews.length);
    assert.deepEqual([preview.paper_previews[0].pmid, preview.paper_previews[0].abstract], ["1000", undefined]);
    assert.match(preview.paper_previews[0].abstract_excerpt, /^Immune evidence/);
    assert.equal(preview.result_metadata.providers.zotero.reason, "Rate limited");
    assert.deepEqual(result.structuredContent, data);
    const path = preview.model_output.full_result_path;
    assert.deepEqual(await readJson(path), data);
    if (process.platform !== "win32") assert.equal((await fs.stat(path)).mode & 0o777, 0o600);
  });
});

test("a full-text preview keeps its provenance, and is not reported as a truncated article", async () => {
  await withDirectory(async artifactRoot => {
    const data: EuropePmcResult = {
      tool: "europe_pmc_fulltext", status: "full_text", identifier: { type: "pmcid", normalized: "PMC555" },
      metadata: { license: "CC BY", is_open_access: true },
      sections: [{ section: "results", heading: "Results", text: "結果 🧪. ".repeat(3000), truncated: false }],
      requested_sections: ["results"], missing_sections: [], section_fallback: false, truncated: false, max_chars: 24000, returned_chars: 24000,
      provenance: { provider: "Europe PMC", api_version: "6.9", search_url: "https://example.org/s", full_text_url: "https://example.org/f" },
      urls: { europe_pmc: "https://example.org/e", pmc: "https://example.org/p" },
    };
    const preview = JSON.parse(textOf(await evidenceResult(EUROPE_PMC_OUTPUT, JSON.stringify(data), data, {}, { artifactRoot })));
    assert.deepEqual([preview.model_output.truncated, preview.result_metadata.truncated], [true, false]);
    assert.deepEqual(preview.result_metadata.provenance, data.provenance);
    assert.ok(preview.section_previews[0].text_excerpt.length < data.sections[0]!.text.length);
  });
});

test("no input exceeds the budget, and long identifiers are omitted, never shortened", async () => {
  await withDirectory(async artifactRoot => {
    for (const value of ["🧪界".repeat(30_000), "\u0000\"\\".repeat(30_000)]) {
      const doi = `10.1000/${"x".repeat(2000)}`;
      const data = { count: 1, papers: [paper({ title: value, authors: Array(50).fill(value), doi })], query: value };
      const text = textOf(await evidenceResult(PUBMED_SEARCH_OUTPUT, JSON.stringify(data.papers), data, {}, { artifactRoot }));
      assert.ok(Buffer.byteLength(text) <= MAX_MODEL_OUTPUT_BYTES);
      const [shown] = JSON.parse(text).paper_previews;
      assert.deepEqual([shown.pmid, shown.doi.omitted], ["1000", true]);
    }
  });
});

test("a failed or cancelled call leaves no file behind", async t => {
  await withDirectory(async artifactRoot => {
    const papers = [paper()];
    const run = (signal?: AbortSignal) => evidenceResult(PUBMED_SEARCH_OUTPUT, JSON.stringify(papers), { count: 1, papers, query: "q" }, {}, { artifactRoot, signal });
    const write = fs.writeFile;
    const controller = new AbortController();
    const mock = t.mock.method(fs, "writeFile", async () => { throw new Error("disk failure"); });
    await assert.rejects(run(), /disk failure/);
    mock.mock.mockImplementation(async (...args: Parameters<typeof write>) => { await write(...args); controller.abort(); });
    await assert.rejects(run(controller.signal), /Request aborted/);
    assert.deepEqual(await fs.readdir(artifactRoot), []);
  });
});
