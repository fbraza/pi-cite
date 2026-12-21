import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import {
  createAgentSession, createCodemodeExtension, DefaultResourceLoader, SessionManager, SettingsManager,
  type AgentSession, type CreateAgentSessionOptions, type ExtensionFactory,
} from "@earendil-works/pi-coding-agent";
import literatureToolsExtension from "../src/pi/index.ts";

const ENV = ["NCBI_API_KEY", "ZOTERO_API_KEY", "ZOTERO_USER_ID", "ZOTERO_LIBRARY", "ZOTERO_GROUP_ID"];

/** Every test in the file starts without credentials or network, and leaves both as they were. */
export function isolate(): void {
  const fetch = globalThis.fetch;
  const saved = ENV.map(name => [name, process.env[name]] as const);
  test.beforeEach(() => {
    for (const name of ENV) delete process.env[name];
    globalThis.fetch = async input => { throw new Error(`Unexpected request: ${String(input)}`); };
  });
  test.afterEach(() => {
    globalThis.fetch = fetch;
    for (const [name, value] of saved) { if (value === undefined) delete process.env[name]; else process.env[name] = value; }
  });
}

export function mockFetch(route: (url: URL, init?: RequestInit) => Response | Promise<Response>): void {
  globalThis.fetch = async (input, init) => route(new URL(String(input)), init);
}

/** One paper, 12345 / 10.1000/example / PMC555, in PubMed, in the Zotero library, and in Europe PMC. */
export function mockProviders({ abstract = "Example abstract.", zoteroTotal = 1 } = {}): void {
  mockFetch(url => {
    if (url.pathname.endsWith("esearch.fcgi")) return Response.json({ esearchresult: { idlist: ["12345"], count: "7" } });
    if (url.pathname.endsWith("efetch.fcgi")) return new Response(`<PubmedArticle><PMID>12345</PMID><ArticleTitle>Example paper</ArticleTitle>
      <AbstractText>${abstract}</AbstractText><ELocationID EIdType="doi">10.1000/example</ELocationID></PubmedArticle>`);
    if (url.pathname === "/keys/current") return Response.json({ userID: 42 });
    if (url.pathname.endsWith("/items/top")) return Response.json(
      [{ key: "OWNED", version: 1, data: { key: "OWNED", itemType: "journalArticle", title: "Example paper", DOI: "10.1000/example" } }],
      { headers: { "Total-Results": String(zoteroTotal) } },
    );
    if (url.pathname.endsWith("/search")) return Response.json(url.searchParams.get("query") === "PMCID:PMC999"
      ? { hitCount: 0, resultList: { result: [] } }
      : { hitCount: 1, resultList: { result: [{ source: "MED", id: "12345", pmcid: "PMC555", isOpenAccess: "Y", license: "CC BY" }] } });
    if (url.pathname.endsWith("/PMC555/fullTextXML"))
      return new Response("<article><body><sec><title>Results</title><p>Example findings.</p></sec></body></article>");
    throw new Error(`Unexpected request: ${url}`);
  });
}

export async function withDirectory(run: (directory: string) => Promise<void>): Promise<void> {
  const directory = await mkdtemp(join(tmpdir(), "pi-cite-test-"));
  try { await run(directory); }
  finally { await rm(directory, { recursive: true, force: true }); }
}

type PiOptions = Pick<CreateAgentSessionOptions, "tools" | "excludeTools" | "noTools"> & {
  defaultTools?: string[];
  manager?: SessionManager;
  extension?: ExtensionFactory;
};

/** A real Pi session with this extension and codemode; no model is called. */
export async function withPi(
  { defaultTools, manager = SessionManager.inMemory(tmpdir()), extension, ...options }: PiOptions,
  run: (pi: { session: AgentSession; resume(): Promise<AgentSession> }) => Promise<void>,
): Promise<void> {
  await withDirectory(async directory => {
    const settingsManager = SettingsManager.inMemory({ defaultTools, compaction: { enabled: false }, retry: { enabled: false } });
    const resourceLoader = new DefaultResourceLoader({
      cwd: directory, agentDir: directory, settingsManager,
      noExtensions: true, noSkills: true, noPromptTemplates: true, noThemes: true, noContextFiles: true,
      extensionFactories: [literatureToolsExtension, createCodemodeExtension({ models: false }), ...(extension ? [extension] : [])],
    });
    const errors: unknown[] = [];
    let session: AgentSession | undefined;
    const open = async (reason: "startup" | "resume") => {
      session?.dispose();
      await resourceLoader.reload();
      assert.deepEqual(resourceLoader.getExtensions().errors, []);
      session = (await createAgentSession({
        cwd: directory, agentDir: directory, resourceLoader, settingsManager, sessionManager: manager,
        sessionStartEvent: { type: "session_start", reason }, ...options,
      })).session;
      await session.bindExtensions({ mode: "print", onError: error => { errors.push(error); } });
      return session;
    };
    try {
      await run({ session: await open("startup"), resume: () => open("resume") });
      assert.deepEqual(errors, []);
    } finally {
      session?.dispose();
    }
  });
}

/** Pi runs nested codemode calls only for a tool call recorded in the session. */
export function codemodeCall(code: string): SessionManager {
  const manager = SessionManager.inMemory(tmpdir());
  manager.appendMessage({
    role: "assistant", content: [{ type: "toolCall", id: "script", name: "codemode", arguments: { code } }],
    api: "openai-completions", provider: "test", model: "test", stopReason: "toolUse", timestamp: Date.now(),
    usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } },
  });
  return manager;
}

export function toolOf(session: AgentSession, name: string) {
  const tool = session.agent.state.tools.find(tool => tool.name === name);
  assert.ok(tool, `${name} is not active`);
  return tool;
}
