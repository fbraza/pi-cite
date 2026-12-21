import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import test from "node:test";
import { Value } from "typebox/value";
import {
  createEuropePmcFulltextTool, createLiteratureReportTool, createLiteratureSearchTool, createPubmedSearchTool, createZoteroSearchTool,
} from "../src/pi/tools.ts";
import { codemodeCall, isolate, mockFetch, mockProviders, toolOf, withDirectory, withPi } from "./helpers.ts";

isolate();
const setKeys = () => { process.env.NCBI_API_KEY = "test-key"; process.env.ZOTERO_API_KEY = "test-key"; };
const calls = [
  { tool: createLiteratureSearchTool(), args: { pubmed_query: "x" } },
  { tool: createPubmedSearchTool(), args: { query: "x" } },
  { tool: createZoteroSearchTool(), args: { query: "x" } },
  { tool: createEuropePmcFulltextTool(), args: { identifier: "PMC555" } },
];

test("each search tool reports progress and returns data matching its schema, without display state", async () => {
  setKeys();
  mockProviders();
  for (const { tool, args } of calls) {
    const progress: string[] = [];
    const result = await tool.execute("call", args as never, undefined, update => progress.push(update.content[0]!.text));
    assert.ok(progress.length > 0, tool.name);
    assert.ok(Value.Check(tool.outputSchema, result.structuredContent), tool.name);
    assert.ok(!("events" in result.structuredContent));
    assert.match(result.content[0]!.text, /Example/);
  }
});

test("the report tool writes into Pi's working directory", async () => {
  await withDirectory(async cwd => {
    const params = { papers: [{ title: "Example paper", pmid: "1" }], output_dir: "review" };
    const result = await createLiteratureReportTool().execute("call", params, undefined, undefined, { cwd });
    assert.equal(result.structuredContent.output_dir, join(cwd, "review"));
    assert.match(await readFile(result.structuredContent.files["literature_report.md"], "utf8"), /Example paper/);
  });
});

test("provider failures and malformed data reject instead of looking like results", async () => {
  await assert.rejects(createZoteroSearchTool().execute("call", { query: "x" }), /ZOTERO_API_KEY is not set/);
  setKeys();
  mockFetch(() => new Response("failure", { status: 503 }));
  for (const { tool, args } of calls) await assert.rejects(tool.execute("call", args as never), /503/, tool.name);
  mockFetch(() => Response.json({ esearchresult: { idlist: [], count: "not a number" } }));
  await assert.rejects(createPubmedSearchTool().execute("call", { query: "x" }), /output schema/);
});

test("a call cannot choose which environment variable is sent to a provider", async () => {
  process.env.PI_CITE_TEST_SECRET = "leaked-value";
  const sent: string[] = [];
  mockFetch((url, init) => { sent.push(`${url} ${JSON.stringify(init?.headers)}`); return Response.json({ esearchresult: { idlist: [] } }); });
  try {
    const args = { query: "x", api_key: "PI_CITE_TEST_SECRET" };
    await createPubmedSearchTool().execute("call", args);
    await assert.rejects(createZoteroSearchTool().execute("call", args), /ZOTERO_API_KEY is not set/);
    assert.equal(sent.length, 1);
    assert.doesNotMatch(sent[0]!, /leaked-value/);
  } finally { delete process.env.PI_CITE_TEST_SECRET; }
});

test("codemode scripts get structured results, rejected failures and namespace guidance", async () => {
  setKeys();
  mockProviders();
  const code = `
    const search = await tools.literature_search({ pubmed_query: "x" });
    const missing = await tools.europe_pmc_fulltext({ identifier: "PMC999" });
    const [failed] = await Promise.allSettled([tools.europe_pmc_fulltext({ identifier: "malformed" })]);
    const namespace = await describeNamespace("literature");
    return { owned: search.papers[0].in_zotero, missing: missing.status, failed: failed.status, tools: namespace.tools.length, guided: namespace.instructions.length > 0 };`;
  await withPi({ defaultTools: ["+codemode"], manager: codemodeCall(code) }, async ({ session }) => {
    const result = await toolOf(session, "codemode").execute("script", { code });
    assert.deepEqual(JSON.parse(result.content.filter(block => block.type === "text").at(-1)!.text),
      { owned: true, missing: "unavailable", failed: "rejected", tools: 5, guided: true });
  });
});

test("stopping a codemode script cancels its request and frees the provider for the next call", async () => {
  const code = 'await tools.pubmed_search({ query: "wait" });';
  let started!: () => void;
  const requested = new Promise<void>(resolve => { started = resolve; });
  mockFetch((url, init) => url.searchParams.get("term") !== "wait"
    ? Response.json({ esearchresult: { idlist: [], count: "0" } })
    : new Promise((_, reject) => { init!.signal!.addEventListener("abort", () => reject(new Error("aborted"))); started(); }));
  await withPi({ defaultTools: ["+codemode"], manager: codemodeCall(code) }, async ({ session }) => {
    const controller = new AbortController();
    const running = toolOf(session, "codemode").execute("script", { code }, controller.signal);
    await requested;
    controller.abort();
    assert.equal((await running).isError, true);
    assert.equal((await createPubmedSearchTool().execute("next", { query: "next" })).structuredContent.count, 0);
  });
});
