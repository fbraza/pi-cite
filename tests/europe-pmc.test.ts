import assert from "node:assert/strict";
import test from "node:test";
import { fetchEuropePmcFulltext, normalizeEuropePmcIdentifier, type EuropePmcFulltextParams } from "../src/core/europe-pmc.ts";
import { isolate, mockFetch } from "./helpers.ts";

isolate();
const record = { source: "MED", id: "12345", pmcid: "PMC555", doi: "10.1000/example", isOpenAccess: "Y", license: "CC BY" };
const search = (records: object[] = [record], hitCount = records.length) => Response.json({ hitCount, resultList: { result: records } });
const isSearch = (url: URL) => url.pathname.endsWith("/search");

async function fulltext(body: string, params: Omit<EuropePmcFulltextParams, "identifier"> = {}) {
  mockFetch(url => isSearch(url) ? search() : new Response(body));
  const result = await fetchEuropePmcFulltext({ identifier: "PMC555", ...params });
  if (result.status !== "full_text") throw new Error("Expected full text");
  return result;
}
const article = (body: string) => `<article><front><abstract><p>EXCLUDED</p></abstract></front><body>${body}</body></article>`;

test("identifiers are normalized, and malformed ones never reach the query", () => {
  for (const [input, normalized, query] of [
    ["https://doi.org/10.1000/Example", "10.1000/example", "DOI:10.1000/example"],
    ["DOI: 10.1000/example", "10.1000/example", "DOI:10.1000/example"],
    ["PMID: 12345", "12345", "EXT_ID:12345 AND SRC:MED"],
    ["PMCID: pmc555", "PMC555", "PMCID:PMC555"],
  ] as const) {
    const identifier = normalizeEuropePmcIdentifier(input);
    assert.deepEqual([identifier.normalized, identifier.query], [normalized, query]);
  }
  for (const input of ["555abc", "PMCID:555", "10.1000/example OR cancer", "10.1000/%xx"]) {
    assert.throws(() => normalizeEuropePmcIdentifier(input), /Malformed/);
  }
});

test("anything but one exact open-access match is unavailable with its reason, without fetching the text", async () => {
  for (const [reason, reply] of [
    ["not_found", () => search([])],
    ["not_found", () => search([{ ...record, doi: "10.1000/different" }])],
    ["ambiguous_match", () => search([record, record])],
    ["ambiguous_match", () => search([record], 6)],
    ["not_open_access", () => search([{ ...record, isOpenAccess: "N" }])],
    ["no_pmcid", () => search([{ ...record, pmcid: undefined }])],
  ] as const) {
    mockFetch(url => { assert.ok(isSearch(url), "No full text may be fetched"); return reply(); });
    const result = await fetchEuropePmcFulltext({ identifier: "10.1000/example" });
    assert.ok(result.status === "unavailable");
    assert.deepEqual([result.reason, result.recommended_fallback], [reason, "pubmed_abstract"]);
  }
});

test("missing and oversized full text is unavailable", async () => {
  const limit = 5 * 1024 * 1024;
  for (const [reason, reply] of [
    ["xml_not_available", () => new Response("missing", { status: 404 })],
    ["source_too_large", () => new Response("x", { headers: { "content-length": String(limit + 1) } })],
    ["source_too_large", () => new Response("x".repeat(limit + 1))],
  ] as const) {
    mockFetch(url => isSearch(url) ? search() : reply());
    const result = await fetchEuropePmcFulltext({ identifier: "PMC555" });
    assert.ok(result.status === "unavailable");
    assert.equal(result.reason, reason);
  }
});

test("requested sections come with subsections and provenance, without figures, tables or supplements", async () => {
  const result = await fulltext(article(`
    <sec><title>Introduction</title><p>Not requested.</p></sec>
    <sec><title>Materials and Methods</title><p>Methods <italic>body</italic>.</p>
      <fig><caption><p>EXCLUDED</p></caption></fig><table-wrap><table><tr><td>EXCLUDED</td></tr></table></table-wrap>
      <supplementary-material><sec><title>EXCLUDED</title><p>EXCLUDED</p></sec></supplementary-material>
      <sec><title>Cohort selection</title><p>Nested &amp; kept.</p></sec></sec>
    <sec><title>Results and Discussion</title><p>Findings.</p></sec>
    <ref-list><ref><mixed-citation>EXCLUDED</mixed-citation></ref></ref-list>`), { sections: ["methods", "discussion", "conclusion"] });
  assert.deepEqual(result.sections.map(({ heading, section, text }) => [heading, section, text]), [
    ["Materials and Methods", "methods", "Methods body."],
    ["Cohort selection", "methods", "Nested & kept."],
    ["Results and Discussion", "discussion", "Findings."],
  ]);
  assert.deepEqual(result.missing_sections, ["conclusion"]);
  assert.equal(result.metadata.license, "CC BY");
  assert.match(result.provenance.full_text_url, /\/PMC555\/fullTextXML$/);
});

test("prose keeps its order, with nested and unheaded paragraphs once each", async () => {
  const result = await fulltext(article(`<p>Beginning.</p><sec><title>Results</title>
    <p>Before.<list><list-item><p>First.</p></list-item><list-item><p>Second.</p></list-item></list>After.</p></sec><p>Ending.</p>`), { sections: ["all"] });
  assert.deepEqual(result.sections.map(({ section, text }) => [section, text]), [
    ["other", "Beginning."], ["results", "Before.\n\nFirst.\n\nSecond.\n\nAfter."], ["other", "Ending."],
  ]);
});

test("unclassified prose replaces missing sections only when none were asked for", async () => {
  const body = article("<sec><title>Overview</title><p>Readable prose.</p></sec>");
  const byDefault = await fulltext(body);
  assert.deepEqual([byDefault.section_fallback, byDefault.sections[0]?.section], [true, "other"]);
  const asked = await fulltext(body, { sections: ["results"] });
  assert.deepEqual([asked.section_fallback, asked.sections, asked.missing_sections], [false, [], ["results"]]);
});

test("excerpts report truncation and never exceed their limits or split a character", async () => {
  const cut = await fulltext(article("<sec><title>Results</title><p>𝛼𝛽 effect</p></sec>"), { sections: ["results"], max_chars: 3 });
  assert.deepEqual([cut.sections[0]!.text, cut.returned_chars, cut.truncated, cut.sections[0]!.truncated], ["𝛼", 2, true, true]);
  const heading = await fulltext(article(`<sec><title>${"x".repeat(1000)}</title><p>x</p></sec>`), { sections: ["all"] });
  assert.deepEqual([heading.sections[0]!.heading.length, heading.truncated], [200, true]);
  const many = await fulltext(article("<sec><title>Results</title><p>x</p></sec>".repeat(1000)), { sections: ["all"] });
  assert.deepEqual([many.sections.length, many.truncated], [50, true]);
});

test("provider errors and anything but one valid article reject", async () => {
  for (const status of [429, 503]) {
    mockFetch(() => new Response("failure", { status }));
    await assert.rejects(fetchEuropePmcFulltext({ identifier: "PMC555" }), new RegExp(`HTTP ${status}`));
  }
  mockFetch(() => new Response("not JSON"));
  await assert.rejects(fetchEuropePmcFulltext({ identifier: "PMC555" }), /malformed search JSON/);
  for (const xml of [
    "<html><body><p>Service unavailable</p></body></html>", "<article/>", "<article><body><sec>",
    "<article><body><sec><p>Broken</sec></body></article>", "<article><front><body><p>x</p></body></front></article>",
  ]) await assert.rejects(fulltext(xml), /unparseable XML|malformed full-text XML/, xml);
});
