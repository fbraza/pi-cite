import assert from "node:assert/strict";
import test from "node:test";
import { stripTerminalSequences, visibleWidth, type Component } from "@earendil-works/pi-tui";
import type { EuropePmcResult } from "../src/core/output-schemas.ts";
import { renderEuropePmcFulltextResult, renderLiteratureSearchResult } from "../src/pi/rendering.ts";
import {
  createEuropePmcFulltextTool, createLiteratureSearchTool, createPubmedSearchTool, createZoteroSearchTool,
} from "../src/pi/tools.ts";

const collapsed = { expanded: false, isPartial: false };
const expanded = { expanded: true, isPartial: false };
const tools = [createLiteratureSearchTool(), createPubmedSearchTool(), createZoteroSearchTool(), createEuropePmcFulltextTool()];
const text = (component: Component, width = 200) => component.render(width).map(stripTerminalSequences).map(line => line.trimEnd()).join("\n");
const paper = { title: "Evidence paper", authors: ["Jane Smith"], pmid: "123", source: "pubmed" };
const provenance = { provider: "Europe PMC", api_version: "6.9", search_url: "https://example.test/search", full_text_url: "https://example.test/xml" } as const;
const fulltext: EuropePmcResult = {
  tool: "europe_pmc_fulltext", status: "full_text", identifier: { type: "pmcid", normalized: "PMC555" },
  metadata: { title: "Evidence paper", pmid: "123", license: "CC BY", is_open_access: true },
  sections: Array.from({ length: 7 }, (_, i) => ({ section: "results" as const, heading: `Section ${i + 1}`, text: "界".repeat(500), truncated: true })),
  requested_sections: ["results", "methods"], missing_sections: ["methods"], section_fallback: false, truncated: true, max_chars: 3500, returned_chars: 3500,
  provenance, urls: { europe_pmc: "https://example.test/e", pmc: "https://example.test/p" },
};
const unavailable: EuropePmcResult = {
  tool: "europe_pmc_fulltext", status: "unavailable", reason: "not_open_access", recommended_fallback: "pubmed_abstract",
  identifier: { type: "pmcid", normalized: "PMC555" }, provenance,
};

test("failed, unfinished and incomplete results never look successful", () => {
  const args = { query: "my query", pubmed_query: "my query", identifier: "PMC555" };
  for (const tool of tools) {
    const failed = text(tool.renderResult({ content: [{ type: "text", text: "HTTP 503" }], details: {} } as never, expanded, undefined, { isError: true, args }));
    assert.match(failed, /failed[\s\S]*(my query|PMC555)[\s\S]*HTTP 503/, tool.name);
    const partial = text(tool.renderResult({ content: [{ type: "text", text: "Working" }], details: {} } as never, { expanded: true, isPartial: true }, undefined, { args }));
    assert.match(partial, /●/, tool.name);
    const missing = text(tool.renderResult({} as never, collapsed));
    assert.match(missing, /details unavailable/, tool.name);
    for (const rendered of [failed, partial, missing]) assert.doesNotMatch(rendered, /✓|no .*papers found/, tool.name);
  }
});

test("a search shows its count, what you own, and whether ownership could be checked", () => {
  const render = (zotero: object, options = collapsed) => text(renderLiteratureSearchResult({ details: {
    count: 7, papers: Array.from({ length: 7 }, () => ({ ...paper, in_zotero: "count" in zotero })), providers: { pubmed: { searched: true, query: "q" }, zotero },
  } }, options));
  assert.match(render({ searched: true, count: 500 }), /✓ literature_search 7 PubMed papers · 7 already in Zotero/);
  assert.match(render({ searched: false, reason: "HTTP 401" }), /✓ .*ownership check unavailable/);
  assert.match(render({ searched: false, reason: "HTTP 401" }, expanded), /query: q[\s\S]*Evidence paper[\s\S]*2 more papers[\s\S]*HTTP 401/);
});

test("full text shows its source, licence and what is missing; unavailable text shows why", () => {
  assert.match(text(renderEuropePmcFulltextResult({ details: fulltext }, collapsed)), /✓ .*7 sections .*truncated/);
  const shown = text(renderEuropePmcFulltextResult({ details: fulltext }, expanded));
  for (const expected of ["PMID:123", "license: CC BY", provenance.full_text_url, "missing sections: methods", "not the complete article", "2 more sections"])
    assert.ok(shown.includes(expected), expected);
  const why = text(renderEuropePmcFulltextResult({ details: unavailable }, expanded));
  assert.match(why, /unavailable: not_open_access[\s\S]*fallback: PubMed abstract \(not fetched\)/);
  assert.doesNotMatch(why, /✓| failed/);
});

test("a shortened model preview links to the complete file", () => {
  const model_output = { truncated: true as const, max_bytes: 1, original_bytes: 2, full_result_bytes: 2, full_result_path: "/tmp/result.json" };
  for (const tool of tools) {
    const details = { ...(tool.name === "europe_pmc_fulltext" ? unavailable : { count: 1, papers: [paper] }), model_output };
    assert.match(text(tool.renderResult({ details } as never, expanded)), /complete JSON: \/tmp\/result\.json/, tool.name);
  }
});

test("lines fit any width, whatever the characters and colours", () => {
  const theme = { fg: (_name: string, value: string) => `\x1b[32m${value}\x1b[0m` };
  const papers = [{ ...paper, title: "免疫🧬e\u0301".repeat(40), authors: ["研究者 👩🏾‍🔬"] }];
  for (const tool of tools) {
    const details = tool.name === "europe_pmc_fulltext" ? fulltext : { count: 1, papers, query: papers[0]!.title };
    const component = tool.renderResult({ details } as never, expanded, theme as never);
    for (const width of [0, 1, 2, 12, 32, 80, 120]) {
      for (const line of component.render(width)) assert.ok(visibleWidth(line) <= width, `${tool.name} at ${width}`);
    }
  }
});
