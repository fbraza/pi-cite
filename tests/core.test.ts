import assert from "node:assert/strict";
import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { credentialsFromEnv } from "../src/core/context.ts";
import { writeLiteratureReport } from "../src/core/report/write.ts";
import { LITERATURE_TOOL_NAMES } from "../src/core/tool-metadata.ts";
import {
  europePmcFulltextTool,
  literatureReportTool,
  literatureSearchTool,
  pubmedSearchTool,
  zoteroSearchTool,
} from "../src/core/tools.ts";
import { createPubmedSearchTool, createZoteroSearchTool } from "../src/pi/tools.ts";

const tools = [literatureSearchTool, pubmedSearchTool, zoteroSearchTool, europePmcFulltextTool, literatureReportTool];

test("core imports no host package or adapter and never reads the environment", async () => {
  const root = new URL("../src/core/", import.meta.url);
  const files = (await readdir(root, { recursive: true })).filter(file => file.endsWith(".ts"));
  assert.ok(files.length > 10);
  for (const file of files) {
    const source = await readFile(new URL(file, root), "utf8");
    assert.doesNotMatch(source, /process\.env/, file);
    const imports = [...source.matchAll(/from "([^"]+)"/g)].map(match => match[1]!);
    for (const specifier of imports) {
      assert.match(specifier, /^(\.\.?\/|node:|typebox(\/|$))/, `${file} imports ${specifier}`);
      const target = new URL(specifier, new URL(file, root));
      if (specifier.startsWith(".")) assert.ok(target.href.startsWith(root.href), `${file} leaves core through ${specifier}`);
    }
  }
});

test("the shared tool list covers every literature tool in order", () => {
  assert.deepEqual(tools.map(tool => tool.name), [...LITERATURE_TOOL_NAMES]);
});

test("credentials come from fixed variables, trimmed, with Zotero only when it has a key", () => {
  assert.deepEqual(credentialsFromEnv({ NCBI_API_KEY: " ncbi ", ZOTERO_USER_ID: "7" }), { ncbiApiKey: "ncbi" });
  assert.deepEqual(credentialsFromEnv({ ZOTERO_API_KEY: "z", ZOTERO_LIBRARY: " Group ", ZOTERO_GROUP_ID: "9" }), {
    ncbiApiKey: undefined,
    zotero: { apiKey: "z", library: "group", groupId: "9", userId: undefined },
  });
  assert.equal(credentialsFromEnv({ ZOTERO_API_KEY: "z" }).zotero?.library, "user");
});

test("a tool call cannot choose which environment variable is sent to a provider", async t => {
  const saved = { ncbi: process.env.NCBI_API_KEY, zotero: process.env.ZOTERO_API_KEY };
  const secret = "PI_CITE_TEST_UNRELATED_SECRET";
  delete process.env.NCBI_API_KEY;
  delete process.env.ZOTERO_API_KEY;
  process.env[secret] = "leaked-value";
  const sent: string[] = [];
  t.mock.method(globalThis, "fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    sent.push(String(input), JSON.stringify(init?.headers ?? {}));
    return Response.json({ esearchresult: { idlist: [], count: "0" } });
  });
  try {
    for (const tool of tools) assert.ok(!("api_key" in tool.parameters.properties), tool.name);
    const pubmed = { query: "x", api_key: secret };
    await createPubmedSearchTool().execute("call", pubmed);
    const zotero = { query: "x", api_key: secret };
    await assert.rejects(createZoteroSearchTool().execute("call", zotero), /ZOTERO_API_KEY is not set/);
    assert.equal(sent.length, 2, "Only the PubMed search reaches the network");
    assert.doesNotMatch(sent.join("\n"), /leaked-value|api_key/);
  } finally {
    delete process.env[secret];
    if (saved.ncbi !== undefined) process.env.NCBI_API_KEY = saved.ncbi;
    if (saved.zotero !== undefined) process.env.ZOTERO_API_KEY = saved.zotero;
  }
});

test("without a working directory the report needs absolute paths, and writes nothing otherwise", async () => {
  const directory = await mkdtemp(join(tmpdir(), "pi-cite-core-"));
  try {
    const papers = [{ title: "A paper", pmid: "1" }];
    await assert.rejects(writeLiteratureReport({ output_dir: "review", papers }, {}), /absolute path/);
    await assert.rejects(writeLiteratureReport({ output_dir: directory, papers_path: "papers.json" }, {}), /absolute path/);
    assert.deepEqual(await readdir(directory), []);
    const result = await writeLiteratureReport({ output_dir: join(directory, "review"), papers }, {});
    assert.equal(result.rows, 1);
    assert.ok((await readFile(result.files["literature_report.md"], "utf8")).includes("A paper"));
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
