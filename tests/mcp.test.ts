import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { McpClient, StdioTransport } from "@earendil-works/pi-mcp";
import { LITERATURE_TOOL_NAMES } from "../src/core/tool-metadata.ts";
import { withDirectory } from "./helpers.ts";

const root = fileURLToPath(new URL("..", import.meta.url));

/** The packed server, installed on its own as npm would, spoken to by the client Pi uses. */
async function withServer(run: (client: McpClient, directory: string) => Promise<void>) {
  await withDirectory(async directory => {
    const packed = execFileSync("npm", ["pack", "--silent", "--pack-destination", directory], { cwd: join(root, "mcp"), encoding: "utf8" });
    execFileSync("tar", ["-xzf", join(directory, packed.trim().split("\n").at(-1)!), "-C", directory]);
    const client = new McpClient({ name: "test", version: "1" });
    await client.connect(new StdioTransport({
      command: process.execPath,
      args: ["--disable-warning=ExperimentalWarning", "--import", join(root, "tests/fixtures/providers.ts"), join(directory, "package/dist/server.js")],
      cwd: directory,
      env: { ZOTERO_API_KEY: "test-key", NCBI_API_KEY: "test-key" },
    }));
    try { await run(client, directory); }
    finally { await client.close(); }
  });
}

test("the packed MCP server offers the tools and the skill, and answers with structured data", { timeout: 60_000 }, async () => {
  await withServer(async (client, directory) => {
    const tools = await client.listTools();
    assert.deepEqual(tools.map(tool => tool.name), ["literature_guide", ...LITERATURE_TOOL_NAMES]);
    for (const tool of tools) assert.equal(tool.outputSchema?.type, "object", `${tool.name}: MCP needs an object at the root`);
    assert.match(client.instructions!.split("\n")[0]!, /literature_guide first/, "Pi Roam shows agents only the first line");

    const call = async (name: string, args: object = {}) => await client.callTool(name, args as never) as any;
    const search = await call("literature_search", { pubmed_query: "x" });
    assert.deepEqual([search.structuredContent.papers[0].pmid, search.structuredContent.papers[0].in_zotero], ["12345", true]);
    assert.equal((await call("europe_pmc_fulltext", { identifier: "PMC999" })).structuredContent.status, "unavailable");
    const failed = await call("europe_pmc_fulltext", { identifier: "malformed" });
    assert.ok(failed.isError);
    assert.match(failed.content[0].text, /Malformed identifier/);

    const papers = [{ title: "Example paper", pmid: "1" }];
    const relative = await call("literature_report", { output_dir: "review", papers });
    assert.match(relative.content[0].text, /absolute path/);
    const report = await call("literature_report", { output_dir: join(directory, "review"), papers });
    assert.ok(existsSync(report.structuredContent.files["literature_report.md"]));

    // A review: saved under base_dir, listed until it is online, then recorded as published.
    const review_name = "nlrp3_inhibition_alzheimers_mouse_models";
    assert.match((await call("literature_report", { review_name, papers })).content[0].text, /Give base_dir/);
    const saved = await call("literature_report", { review_name, base_dir: directory, papers });
    assert.equal(saved.structuredContent.review.status, "pending");
    assert.equal((await call("literature_reviews", { base_dir: directory, unsynced: true })).structuredContent.reviews.length, 1);
    const recorded = await call("literature_review_record", { review_name, base_dir: directory, status: "online", artifact_id: "a1", artifact_url: "https://example.test/a1", version: 1 });
    assert.equal(recorded.structuredContent.review.status, "online");
    assert.equal((await call("literature_reviews", { base_dir: directory, unsynced: true })).structuredContent.reviews.length, 0);

    // The skill is the repository's, except for the page about this host.
    const guide = async (file?: string) => (await call("literature_guide", file ? { file } : {})).structuredContent.text;
    const skill = join(root, "skills/literature");
    assert.equal(await guide(), await readFile(join(skill, "SKILL.md"), "utf8"));
    assert.match(await guide("references/calling-the-tools.md"), /^# Calling the tools over MCP/);
    for (const [, file] of (await guide()).matchAll(/`(references\/[\w-]+\.md)`/g)) assert.ok(await guide(file), file);
    assert.ok((await call("literature_guide", { file: "../../package.json" })).isError);
  });
});
