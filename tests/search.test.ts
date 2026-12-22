import assert from "node:assert/strict";
import test from "node:test";
import type { CallContext } from "../src/core/context.ts";
import { dedupeLiteraturePapers, searchLiterature } from "../src/core/literature-search.ts";
import { parsePubmedArticle, searchPubmed } from "../src/core/pubmed.ts";
import { htmlDecode } from "../src/core/shared.ts";
import type { PaperRecord } from "../src/core/types.ts";
import { fetchAllZoteroTopItems, zoteroItemToPaperRecord } from "../src/core/zotero.ts";
import { isolate, mockFetch, mockProviders } from "./helpers.ts";

isolate();
const credentials: CallContext["credentials"] = { ncbiApiKey: "NCBI-SECRET", zotero: { apiKey: "ZOTERO-SECRET", library: "user" } };

test("a PubMed record keeps escaped text, every author in order, and its identifiers", () => {
  assert.deepEqual(parsePubmedArticle(`<PubmedArticle><PMID Version="1">1</PMID><Title>Example Journal</Title>
    <PubDate><Year>2024</Year></PubDate><ArticleTitle>IL-1<i>β</i> &amp; ageing</ArticleTitle>
    <AbstractText>Ages &lt; 18 and scores &gt; 8.</AbstractText><AbstractText>Second part.</AbstractText>
    <Author><LastName>Smith</LastName></Author>
    <Author><LastName>Lee</LastName><ForeName>Ada</ForeName><Initials>A</Initials></Author>
    <Author><CollectiveName>NLRP3 Consortium</CollectiveName></Author>
    <PublicationType UI="D1">Review</PublicationType><DescriptorName>Humans</DescriptorName>
    <ArticleId IdType="doi">10.1000/example</ArticleId><ArticleId IdType="pmc">PMC555</ArticleId></PubmedArticle>`), {
    pmid: "1", pmcid: "PMC555", doi: "10.1000/example", title: "IL-1 β & ageing",
    abstract: "Ages < 18 and scores > 8. Second part.", authors: ["Smith", "Ada Lee", "NLRP3 Consortium"],
    journal: "Example Journal", year: 2024, publication_types: ["Review"], mesh_terms: ["Humans"], source: "pubmed",
  });
  assert.equal(htmlDecode("&amp;lt; &#946; &#x3B1; <![CDATA[a < b]]>"), "&lt; β α a < b", "Entities decode once");
});

test("a PubMed error reply fails the search, while no matches is an empty success with the full query", async () => {
  for (const [body, reason] of [
    [{ esearchresult: { ERROR: "Invalid query" } }, /PubMed search failed: Invalid query/],
    [{ error: "API key invalid" }, /PubMed search failed: API key invalid/],
    [{}, /PubMed search failed: the response had no result list/],
  ] as const) {
    mockFetch(() => Response.json(body));
    await assert.rejects(searchPubmed({ query: "x" }), reason);
  }
  mockFetch(() => Response.json({ esearchresult: { count: "0", idlist: [] } }));
  assert.deepEqual(await searchPubmed({ query: "nlrp3[tiab]", date_from: "2020/01/01", publication_types: ["Review"] }), {
    count: 0, papers: [], total: 0,
    query: 'nlrp3[tiab] AND ("Review"[Publication Type]) AND (2020/01/01:3000/12/31[Date - Publication])',
  });
  mockProviders();
  const identifiers = await searchPubmed({ query: "x", fetch_abstracts: false });
  assert.deepEqual(identifiers.papers.map(paper => paper.pmid), ["12345"]);
});

test("one study found under different identifiers is merged, even when a later record links them", () => {
  const papers: PaperRecord[] = [
    { pmid: "111", title: "Study", source: "pubmed" },
    { doi: "https://doi.org/10.1000/X", title: "Study (Zotero copy)", source: "zotero", in_zotero: true, zotero_key: "Z1" },
    { pmid: "999", title: "Other", source: "pubmed" },
    { pmid: "111", doi: "10.1000/x", title: "Study", abstract: "Evidence", source: "pubmed" },
    { title: "Same title!", year: 2020 }, { title: "same title", year: 2020, pmcid: "PMC1" }, { title: "same title", year: 2021 },
  ];
  const merged = dedupeLiteraturePapers(papers);
  assert.equal(merged.length, 4);
  assert.deepEqual([merged[0]!.pmid, merged[0]!.zotero_key, merged[0]!.abstract, merged[0]!.sources], ["111", "Z1", "Evidence", ["pubmed", "zotero"]]);
});

test("Zotero items give the identifiers kept in the extra field", () => {
  const paper = zoteroItemToPaperRecord({ key: "K", version: 1, meta: { parsedDate: "2023-06-01" }, data: {
    key: "K", itemType: "journalArticle", title: "Owned", DOI: "https://doi.org/10.1000/example", extra: "PMID: 111\nPMCID: PMC555",
    creators: [{ firstName: "Jane", lastName: "Smith" }, { name: "Consortium" }],
  } });
  assert.deepEqual([paper.pmid, paper.pmcid, paper.doi, paper.year, paper.authors, paper.zotero_key],
    ["111", "PMC555", "10.1000/example", 2023, ["Jane Smith", "Consortium"], "K"]);
});

test("a paper is 'not owned' only after a scan of the whole Zotero library", async () => {
  const owned = async (paper: string, total: number) => {
    mockProviders({ zoteroTotal: total });
    const route = globalThis.fetch;
    mockFetch(async (url, init) => url.pathname.endsWith("efetch.fcgi")
      ? new Response(`<PubmedArticle><PMID>1</PMID><ArticleTitle>T</ArticleTitle><ELocationID EIdType="doi">${paper}</ELocationID></PubmedArticle>`)
      : route(url, init));
    return (await searchLiterature({ pubmed_query: "x" }, { credentials })).papers[0]!.in_zotero;
  };
  assert.equal(await owned("10.1000/example", 1), true);
  assert.equal(await owned("10.1000/other", 1), false);
  assert.equal(await owned("10.1000/other", 5000), undefined);
});

test("the Zotero library is read once, shared, and read again only after it changes", async () => {
  mockProviders();
  const route = globalThis.fetch;
  let version = 5;
  let scans = 0;
  let checks = 0;
  mockFetch(async (url, init) => {
    if (!url.pathname.endsWith("/items/top")) return route(url, init);
    const since = new Headers(init?.headers).get("If-Modified-Since-Version");
    if (since !== null) {
      checks++;
      return new Response(since === String(version) ? null : "[]", { status: since === String(version) ? 304 : 200 });
    }
    scans++;
    const response = await route(url, init) as Response;
    response.headers.set("Last-Modified-Version", String(version));
    return response;
  });
  const own = { credentials: { zotero: { apiKey: "reuse", library: "user" } } } as const;
  const search = async () => (await searchLiterature({ pubmed_query: "x", fetch_abstracts: false }, own)).providers.zotero;
  await Promise.all([search(), search()]);
  assert.equal((await search())?.searched, true);
  assert.deepEqual([scans, checks], [1, 2]);
  version = 6;
  await search();
  assert.equal(scans, 2);
});

test("a host's deadline returns the papers while the library is still being read, for the next search", async () => {
  mockProviders();
  const route = globalThis.fetch;
  let finish!: () => void;
  const slow = new Promise<void>(resolve => { finish = resolve; });
  mockFetch(async (url, init) => { if (url.pathname === "/keys/current") await slow; return route(url, init); });
  const context: CallContext = { credentials: { zotero: { apiKey: "slow", library: "user" } }, ownershipDeadlineMs: 0 };
  const early = await searchLiterature({ pubmed_query: "x" }, context);
  assert.equal(early.papers[0]!.in_zotero, undefined);
  assert.ok(early.providers.zotero?.searched === false);
  assert.match(early.providers.zotero.reason, /still being read/);
  finish();
  const later = await searchLiterature({ pubmed_query: "x" }, { ...context, ownershipDeadlineMs: 5000 });
  assert.equal(later.papers[0]!.in_zotero, true);
});

test("provider failures never reveal keys or response bodies, and a Zotero failure keeps the PubMed papers", async () => {
  mockFetch(() => new Response("body NCBI-SECRET", { status: 500 }));
  await assert.rejects(searchPubmed({ query: "x" }, { credentials }), (error: Error) => {
    assert.match(error.message, /^500 .*api_key=REDACTED/);
    assert.doesNotMatch(error.message, /SECRET/);
    return true;
  });
  mockProviders();
  const route = globalThis.fetch;
  mockFetch((url, init) => url.hostname === "api.zotero.org" ? new Response("body ZOTERO-SECRET", { status: 403 }) : route(url, init));
  const result = await searchLiterature({ pubmed_query: "x" }, { credentials });
  assert.equal(result.papers.length, 1);
  assert.equal(result.papers[0]!.in_zotero, undefined);
  assert.ok(result.providers.zotero?.searched === false);
  assert.match(result.providers.zotero.reason, /^Zotero API 403 for \/keys\/current$/);
});

test("the Zotero key never follows a next page to another host", async () => {
  const hosts: string[] = [];
  mockFetch(url => {
    hosts.push(url.hostname);
    return Response.json([{ key: "A", data: { key: "A", itemType: "book" } }], {
      headers: { "Total-Results": "300", Link: '<https://evil.example/items?start=100>; rel="next"' },
    });
  });
  await fetchAllZoteroTopItems({ apiKey: "k", library: { type: "user", id: "7" } });
  assert.deepEqual(hosts, ["api.zotero.org"]);
});

test("cancelling during the ownership check rejects instead of returning unchecked papers", async () => {
  const controller = new AbortController();
  mockProviders();
  const route = globalThis.fetch;
  mockFetch((url, init) => {
    if (url.pathname !== "/keys/current") return route(url, init);
    controller.abort();
    throw new Error("aborted");
  });
  await assert.rejects(searchLiterature({ pubmed_query: "x" }, { credentials, signal: controller.signal }), /Request aborted/);
});
