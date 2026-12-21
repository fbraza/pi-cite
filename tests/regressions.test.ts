/**
 * Regressions for the defects found while porting pi-cite to executor-cite (Codex review), carried
 * back here: XML decoding, author parsing, PubMed error replies, deduplication, Zotero ownership and
 * error hygiene, report output, Unicode handling, and request-gate cancellation.
 */
import assert from "node:assert/strict";
import { getEventListeners } from "node:events";
import test from "node:test";
import { fetchEuropePmcFulltext } from "../src/core/europe-pmc.ts";
import { createLiteratureSearchTool, createPubmedSearchTool } from "../src/pi/tools.ts";
import { dedupeLiteraturePapers } from "../src/core/literature-search.ts";
import { parseAuthors, parsePubmedArticle } from "../src/core/pubmed.ts";
import { classifyExperimentType, extractAllExperiments, keywordMatch } from "../src/core/report/experiments.ts";
import { buildReport } from "../src/core/report/report.ts";
import { summarizePapers } from "../src/core/report/synthesis.ts";
import { buildTableRows, rowsToMarkdown } from "../src/core/report/table.ts";
import { pyDecimal, pySplit, pyStrip } from "../src/core/report/types.ts";
import { createRequestGate } from "../src/core/request-gate.ts";
import { htmlDecode } from "../src/core/shared.ts";
import type { PaperRecord } from "../src/core/types.ts";
import { fetchAllZoteroTopItems } from "../src/core/zotero.ts";

const ENV = ["NCBI_API_KEY", "ZOTERO_API_KEY", "ZOTERO_USER_ID", "ZOTERO_LIBRARY", "ZOTERO_GROUP_ID"] as const;
const originalEnv = Object.fromEntries(ENV.map((name) => [name, process.env[name]]));
const originalFetch = globalThis.fetch;

test.beforeEach(() => {
  for (const name of ENV) delete process.env[name];
});
test.afterEach(() => {
  globalThis.fetch = originalFetch;
  for (const name of ENV) {
    if (originalEnv[name] === undefined) delete process.env[name];
    else process.env[name] = originalEnv[name];
  }
});

const json = (body: unknown, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { headers: { "content-type": "application/json", ...headers } });

function mock(route: (url: URL) => Response | Promise<Response>) {
  globalThis.fetch = (async (input: RequestInfo | URL) => route(new URL(String(input)))) as typeof fetch;
}

const pubmed = (query: string, extra: Record<string, unknown> = {}) =>
  createPubmedSearchTool().execute("call", { query, ...extra });
const literature = (pubmed_query: string, extra: Record<string, unknown> = {}) =>
  createLiteratureSearchTool().execute("call", { pubmed_query, ...extra });

const isWellFormed = (text: string) => !/[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/.test(text);

test("XML decoding keeps escaped comparisons, strips markup, and decodes each entity once", () => {
  assert.equal(htmlDecode("Included ages &lt; 18 and excluded scores &gt; 8."), "Included ages < 18 and excluded scores > 8.");
  assert.equal(htmlDecode("IL-1<i>β</i> &amp; IL-18 at p&lt;0.05"), "IL-1 β & IL-18 at p<0.05");
  assert.equal(htmlDecode("&amp;lt; stays literal"), "&lt; stays literal");
  assert.equal(htmlDecode("&#946;-amyloid &#x3B1;-syn &unknown;"), "β-amyloid α-syn &unknown;");
  assert.equal(htmlDecode("<![CDATA[a < b && c > d]]> after"), "a < b && c > d after");
  const article = parsePubmedArticle(
    "<PubmedArticle><PMID>1</PMID><ArticleTitle>T</ArticleTitle><Abstract><AbstractText>Included ages &lt; 18 and excluded scores &gt; 8.</AbstractText></Abstract></PubmedArticle>",
  );
  assert.equal(article.abstract, "Included ages < 18 and excluded scores > 8.");
});

test("author parsing never merges parts of neighbouring authors", () => {
  const xml = `<AuthorList>
    <Author ValidYN="Y"><LastName>Smith</LastName></Author>
    <Author ValidYN="Y"><LastName>Lee</LastName><ForeName>Ada</ForeName><Initials>A</Initials></Author>
    <Author><CollectiveName>NLRP3 Consortium</CollectiveName></Author>
    <Author><LastName>O&apos;Neil</LastName><Initials>JK</Initials></Author>
  </AuthorList>`;
  assert.deepEqual(parseAuthors(xml), ["Smith", "Ada Lee", "NLRP3 Consortium", "JK O'Neil"]);
});

test("an HTTP 200 PubMed error object fails the search instead of returning no papers", async () => {
  for (const body of [{ esearchresult: { ERROR: "Invalid query syntax" } }, { error: "API key invalid" }, { header: {} }]) {
    mock(() => json(body));
    await assert.rejects(pubmed("x"), /PubMed search failed/, JSON.stringify(body));
    await assert.rejects(literature("x"), /PubMed search failed/, JSON.stringify(body));
  }
  // NCBI's ordinary "nothing matched" reply is still an empty, successful search.
  mock(() => json({ esearchresult: { count: "0", idlist: [], errorlist: { phrasesnotfound: ["zzzz"] } } }));
  const empty = await pubmed("zzzz");
  assert.equal(empty.structuredContent.count, 0);
});

test("PubMed errors never echo the NCBI API key", async () => {
  process.env.NCBI_API_KEY = "NCBI-SECRET-KEY";
  mock(() => new Response("oops", { status: 500, statusText: "Server Error" }));
  await assert.rejects(pubmed("x"), (error: Error) => {
    assert.match(error.message, /^500 Server Error for https:\/\/eutils\.ncbi\.nlm\.nih\.gov\//);
    assert.match(error.message, /api_key=REDACTED/);
    assert.doesNotMatch(error.message, /SECRET/);
    return true;
  });
});

test("deduplication merges groups bridged by a later record", () => {
  const papers: PaperRecord[] = [
    { pmid: "111", title: "Study", source: "pubmed" },
    { doi: "10.1000/x", title: "Study (Zotero copy)", source: "zotero", in_zotero: true, zotero_key: "Z1" },
    { title: "Other", pmid: "999", source: "pubmed" },
    { pmid: "111", doi: "10.1000/x", title: "Study", source: "pubmed" },
  ];
  const merged = dedupeLiteraturePapers(papers);
  assert.equal(merged.length, 2);
  assert.equal(merged[0]!.pmid, "111");
  assert.equal(merged[0]!.doi, "10.1000/x");
  assert.equal(merged[0]!.zotero_key, "Z1");
  assert.deepEqual(merged[0]!.sources, ["pubmed", "zotero"]);
  assert.equal(merged[1]!.pmid, "999");
  // A later record matching only the absorbed group's DOI joins the same paper.
  assert.equal(dedupeLiteraturePapers([...papers, { doi: "10.1000/X", title: "Study", source: "pubmed" }]).length, 2);
});

test("Markdown cells escape pipes so rows keep their columns", () => {
  const rows = buildTableRows([{ pmid: "1", doi: "10.1/a", pmcid: "PMC9", title: "A | B", abstract: "x" }]);
  const line = rowsToMarkdown(rows).trimEnd().split("\n").at(-1)!;
  const cells = line.slice(2, -2).split(/(?<!\\) \| /);
  assert.equal(cells.length, Object.keys(rows[0]!).length);
  assert.ok(line.includes("https://doi.org/10.1/a \\| https://www.ncbi.nlm.nih.gov/pmc/articles/PMC9/"));
  assert.ok(line.includes("A \\| B"));
  // CSV keeps the plain value.
  assert.match(buildReport({ papers: [{ pmid: "1", doi: "10.1/a", pmcid: "PMC9", title: "t" }] }).files["paper_summary_table.csv"]!, /https:\/\/doi\.org\/10\.1\/a \| https/);
});

test("ownership is Unknown unless a complete scan checked the paper", async () => {
  process.env.ZOTERO_API_KEY = "k";
  const zoteroItem = (key: string, doi: string) => ({ key, version: 1, data: { key, itemType: "journalArticle", title: `Item ${key}`, DOI: doi } });
  const route = (total: number) => (url: URL) => {
    if (url.pathname.endsWith("esearch.fcgi")) return json({ esearchresult: { idlist: ["1", "2"], count: "2" } });
    if (url.pathname.endsWith("efetch.fcgi")) {
      return new Response(`<PubmedArticle><PMID>1</PMID><ArticleTitle>Owned</ArticleTitle><ELocationID EIdType="doi">10.1/owned</ELocationID></PubmedArticle>
        <PubmedArticle><PMID>2</PMID><ArticleTitle>Other</ArticleTitle><ELocationID EIdType="doi">10.1/other</ELocationID></PubmedArticle>`);
    }
    if (url.pathname === "/keys/current") return json({ userID: 7 });
    return json([zoteroItem("Z1", "10.1/owned")], { "Total-Results": String(total) });
  };

  mock(route(1));
  const complete = (await literature("x")).structuredContent;
  assert.deepEqual(complete.papers.map((paper) => paper.in_zotero), [true, false]);

  mock(route(5000));
  const partial = (await literature("x")).structuredContent;
  assert.deepEqual(partial.papers.map((paper) => paper.in_zotero), [true, undefined]);
  assert.deepEqual(partial.providers.zotero, { searched: true, count: 1, query: "ownership scan", total: 5000 });

  const table = (papers: PaperRecord[]) => buildTableRows(papers).map((row) => row["In Zotero"]);
  assert.deepEqual(table(complete.papers), ["Yes", "No"]);
  assert.deepEqual(table(partial.papers), ["Yes", "Unknown"]);
  assert.deepEqual(table([{ title: "never checked" }]), ["Unknown"]);
});

test("literature_search reports the filtered query when PubMed finds nothing", async () => {
  mock(() => json({ esearchresult: { count: "0", idlist: [] } }));
  const reply = await literature("nlrp3[tiab]", { date_from: "2020/01/01", publication_types: ["Review"] });
  assert.deepEqual(reply.structuredContent.providers.pubmed, {
    searched: true,
    count: 0,
    query: 'nlrp3[tiab] AND ("Review"[Publication Type]) AND (2020/01/01:3000/12/31[Date - Publication])',
    total: 0,
  });
});

test("a Zotero failure reports status and path, never the response body", async () => {
  process.env.ZOTERO_API_KEY = "ZOTERO-SECRET-ECHO";
  mock((url) => {
    if (url.hostname === "eutils.ncbi.nlm.nih.gov") {
      return url.pathname.endsWith("esearch.fcgi")
        ? json({ esearchresult: { idlist: ["1"], count: "1" } })
        : new Response("<PubmedArticle><PMID>1</PMID><ArticleTitle>T</ArticleTitle></PubmedArticle>");
    }
    return new Response("Invalid key ZOTERO-SECRET-ECHO", { status: 403, statusText: "Forbidden" });
  });
  const reply = await literature("x");
  const zotero = reply.structuredContent.providers.zotero;
  assert.ok(zotero && !zotero.searched);
  assert.match(zotero.reason, /^Zotero API 403( Forbidden)? for \/keys\/current$/);
  assert.doesNotMatch(JSON.stringify(reply), /SECRET/);
});

test("Zotero pagination never follows a next link off api.zotero.org", async () => {
  const requested: string[] = [];
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    requested.push(String(input));
    return json([{ key: "A", version: 1, data: { key: "A", itemType: "journalArticle", title: "A" } }], {
      "Total-Results": "300",
      Link: '<https://evil.example/users/7/items/top?start=100>; rel="next"',
    });
  }) as typeof fetch;
  const { items } = await fetchAllZoteroTopItems({ apiKey: "k", library: { type: "user", id: "7" } });
  assert.equal(items.length, 1);
  assert.deepEqual(requested.map((url) => new URL(url).hostname), ["api.zotero.org"]);
});

test("keyword matching uses Unicode word boundaries like Python's re", () => {
  assert.equal(classifyExperimentType("βHeLa cells were imaged"), "unclassified");
  assert.equal(classifyExperimentType("β HeLa cells"), "in_vitro");
  assert.equal(keywordMatch("in vivo", ["in vivo"]), true);
  assert.equal(keywordMatch("éin vivo", ["in vivo"]), false);
  assert.equal(keywordMatch("in vivoé", ["in vivo"]), false);
  assert.equal(keywordMatch("_mice", ["mice"]), false);
  // A keyword ending in a non-word character needs a word character after it, as in Python.
  assert.equal(keywordMatch("phospho-ERK", ["phospho-"]), true);
  assert.equal(keywordMatch("phospho- ERK", ["phospho-"]), false);
  assert.deepEqual(extractAllExperiments([{ title: "βHeLa", abstract: "" }]).experiments[0]!.cell_lines, "");
});

test("finding sentences and Europe PMC excerpts are cut on code-point boundaries", async () => {
  const sentence = `In vitro cells showed that treatment significantly reduced ${"𝛼".repeat(300)} levels.`;
  const finding = extractAllExperiments([{ title: "", abstract: sentence }]).experiments[0]!.key_findings;
  assert.equal(Array.from(finding).length, 300);
  assert.ok(finding.endsWith("𝛼..."), finding.slice(-8));
  assert.ok(isWellFormed(finding));

  globalThis.fetch = (async (input: RequestInfo | URL) => String(input).includes("/search?")
    ? json({ hitCount: 1, resultList: { result: [{ source: "PMC", id: "PMC5", pmcid: "PMC5", isOpenAccess: "Y" }] } })
    : new Response(`<article><body><sec><title>Results</title><p>𝛼𝛽 effect</p></sec></body></article>`)) as typeof fetch;
  for (const max_chars of [1, 2, 3]) {
    const result = await fetchEuropePmcFulltext({ identifier: "PMC5", sections: ["results"], max_chars });
    if (result.status !== "full_text") throw new Error("expected full text");
    const text = result.sections[0]!.text;
    assert.ok(isWellFormed(text), `max_chars ${max_chars}: ${JSON.stringify(text)}`);
    assert.ok(text.length <= max_chars);
    assert.equal(result.returned_chars, text.length);
    assert.equal(result.truncated, true);
  }
});

test("evidence_source and author lists use Python's whitespace rules", () => {
  assert.equal(pyStrip("\u0085 x \u001f"), "x");
  assert.equal(pyStrip("\ufeffx"), "\ufeffx");
  assert.deepEqual(pySplit("a\u0085b\u001cc  d"), ["a", "b", "c", "d"]);
  assert.throws(
    () => buildTableRows([{ pmid: "1", evidence_source: "\u0085" }], [], "general", true),
    /Evidence provenance is required for PMID:1/,
  );
  const [row] = buildTableRows([{ pmid: "1", evidence_source: "\u0085 PubMed abstract (fallback) \u0085", authors: "\u0085Smith J\u0085; Lee A" }], [], "general", true);
  assert.equal(row!["Evidence Source"], "PubMed abstract (fallback)");
  assert.equal(row!["Authors (year)"], "Smith J et al. (n.d.)");
});

test("extracted experiments reach papers without identifiers, and curated keys stay typed", () => {
  const result = buildReport({ papers: [{ title: "HeLa cells" }, { title: "Mice in vivo" }], mode: "preclinical" });
  const rows = result.files["paper_summary_table.csv"]!.split("\r\n");
  assert.match(rows[1]!, /,in_vitro,HeLa,/);
  assert.match(rows[2]!, /,in_vivo,,/);

  const curated = (pmid: string | number, type: string) => ({
    pmid, doi: "", title: "", authors: "", publication_date: "", experiment_type: type, cell_lines: "", assays: "",
    in_vitro_findings: "", animal_models: "", endpoints: "", in_vivo_findings: "", key_findings: "",
  });
  const typed = buildTableRows([{ pmid: "1" }, { pmid: 1 }], [curated("1", "string-keyed"), curated(1, "number-keyed")], "preclinical");
  assert.deepEqual(typed.map((row) => row["Experiment Type"]), ["string-keyed", "number-keyed"]);
});

test("counts accept values named like Object.prototype members", () => {
  const experiment = (cell_lines: string) => ({
    pmid: "1", doi: "", title: "", authors: "", publication_date: "", experiment_type: "in_vitro", cell_lines, assays: "",
    in_vitro_findings: "", animal_models: "", endpoints: "", in_vivo_findings: "", key_findings: "",
  });
  const report = buildReport({
    papers: [{ pmid: "1", title: "x" }],
    mode: "preclinical",
    experiments: [experiment("constructor"), experiment("toString"), experiment("constructor"), experiment("__proto__")],
  });
  assert.deepEqual(report.synthesis.model_systems, Object.fromEntries([["constructor", 2], ["toString", 1], ["__proto__", 1]]));
});

test("years written with non-ASCII decimal digits count toward the year range", () => {
  assert.equal(pyDecimal("２０２４"), 2024);
  assert.equal(pyDecimal("٢٠١٩"), 2019);
  assert.equal(pyDecimal("𝟐𝟎𝟐𝟎"), 2020);
  assert.equal(pyDecimal("20a4"), undefined);
  assert.equal(pyDecimal("²"), undefined);
  assert.deepEqual(summarizePapers([{ year: "２０２４" }, { year: 2019 }, { year: "n.d." }]).year_range, [2019, 2024]);
});

test("the request gate hands off past cancelled waiters and releases on owner cancellation", async () => {
  const gate = createRequestGate();
  let finishA!: () => void;
  const a = gate.run(() => new Promise<string>((resolve) => { finishA = () => resolve("a"); }));
  const cancelB = new AbortController();
  const b = gate.run(async () => "b", { signal: cancelB.signal });
  const c = gate.run(async () => "c");
  const bRejected = assert.rejects(b, /Request aborted/);
  cancelB.abort();
  await bRejected;
  assert.equal(getEventListeners(cancelB.signal, "abort").length, 0);
  finishA();
  assert.equal(await a, "a");
  assert.equal(await c, "c");

  // An owner cancelled mid-operation frees the lane even if its operation never settles.
  const cancelD = new AbortController();
  let started!: () => void;
  const running = new Promise<void>((resolve) => { started = resolve; });
  const d = gate.run(() => { started(); return new Promise<never>(() => {}); }, { signal: cancelD.signal });
  const e = gate.run(async () => "e");
  await running;
  cancelD.abort();
  await assert.rejects(d, /Request aborted/);
  assert.equal(await Promise.race([e, new Promise((resolve) => setTimeout(() => resolve("stuck"), 200))]), "e");
});

test("curated preclinical experiments get the same deliverables as extracted ones", () => {
  const extracted = buildReport({ papers: [{ pmid: "1", title: "HeLa cells" }], mode: "preclinical" });
  const curated = buildReport({ papers: [{ pmid: "1", title: "HeLa cells" }], mode: "preclinical", experiments: extracted.experiments });
  assert.deepEqual(curated.experiments, extracted.experiments);
  assert.equal(curated.files["experiment_extraction.csv"], extracted.files["experiment_extraction.csv"]);
  assert.deepEqual(curated.extraction, { processed: 1, in_vitro: 1, in_vivo: 0, both: 0, unclassified: 0 });
});
