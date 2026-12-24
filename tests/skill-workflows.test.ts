import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;
const read = (path: string) => readFile(new URL(`../${path}`, import.meta.url), "utf8");
const found = { count: 3, providers: {}, papers: [{ pmid: "1" }, { pmid: "2" }, { pmid: "1" }] };

/** The two hosts differ in how a call answers and fails, which the skill's scripts must handle. */
const hosts = {
  Pi: {
    page: "skills/literature/references/calling-the-tools.md", search: "literature_search",
    answer: () => found,
    fail: () => { throw new Error("HTTP 503"); },
  },
  "Pi Roam": {
    page: "mcp/calling-the-tools.md", search: "mcp__cite__literature_search",
    answer: () => ({ content: [], structuredContent: found }),
    fail: () => ({ content: [{ type: "text", text: "HTTP 503" }], isError: true }),
  },
};

for (const [name, { page, search, answer, fail }] of Object.entries(hosts)) {
  test(`the search script for ${name} merges papers, keeps failures, and saves both`, async () => {
    const script = (await read(page)).match(/```js\n([\s\S]*?)\n```/)![1];
    const saved: string[] = [];
    let calls = 0;
    const tools = {
      [search]: async () => calls++ === 0 ? answer() : fail(),
      write: async ({ content }: { content: string }) => { saved.push(content); },
    };
    await new AsyncFunction("tools", "text", script)(tools, () => {});
    const { papers, failures } = JSON.parse(saved[0]!);
    assert.deepEqual(papers.map((paper: { pmid: string }) => paper.pmid), ["1", "2"]);
    assert.match(failures[0].error, /HTTP 503/);
  });
}

test("the skill names only reference files that exist", async () => {
  for (const file of ["SKILL.md", "references/pubmed-queries.md", "references/calling-the-tools.md"]) {
    for (const [, reference] of (await read(`skills/literature/${file}`)).matchAll(/`(references\/[\w-]+\.md)`/g)) {
      assert.ok(await read(`skills/literature/${reference}`), reference);
    }
  }
});

/** The Radius tools answer like the MCP ones: a failed call resolves with isError. */
test("the publish script reads the whole report, publishes it, and records what happened", async () => {
  const page = await read("mcp/calling-the-tools.md");
  const script = page.slice(page.indexOf("## Publish to Radius")).match(/```js\n([\s\S]*?)\n```/)![1]!;
  const lines = Array.from({ length: 5000 }, (_, index) => `line ${index + 1}`);
  const answer = (artifact: object) => ({ content: [], structuredContent: { artifact } });
  const failure = (text: string) => ({ content: [{ type: "text", text }], isError: true });

  async function run(artifact: object, radius: Record<string, (args: any) => unknown>) {
    const recorded: any[] = [];
    const published: any[] = [];
    const tools = {
      mcp__cite__literature_reviews: async () => ({ content: [], structuredContent: { reviews: [{ folder: "/p/literature_review/nlrp3_inhibition_alzheimers_mouse_models", review: { name: "nlrp3_inhibition_alzheimers_mouse_models", topic: "NLRP3", artifact } }] } }),
      // The real read returns 2000 lines at a time, and fails past the end.
      read: async ({ offset = 1 }: { offset?: number }) => {
        if (offset > lines.length) throw new Error("Offset is beyond the end of the file");
        return lines.slice(offset - 1, offset - 1 + 2000).join("\n");
      },
      mcp__cite__literature_review_record: async (args: object) => { recorded.push(args); return { content: [], structuredContent: { review: {} } }; },
      ...Object.fromEntries(Object.entries(radius).map(([name, call]) => [name, async (args: any) => { published.push([name, args]); return call(args); }])),
    };
    await new AsyncFunction("tools", "text", script)(tools, () => {});
    return { recorded: recorded[0], published };
  }

  const created = await run({ status: "pending" }, { mcp__radius__artifacts_create: () => answer({ id: "a1", url: "https://r/a1", latest_version: 1, expires_at: "2999-01-01T00:00:00Z" }) });
  assert.deepEqual(created.published[0][1].content.split("\n"), lines, "the whole report, not the first 2000 lines");
  assert.deepEqual(created.recorded, { review_name: "nlrp3_inhibition_alzheimers_mouse_models", base_dir: "/absolute/path/to/project", status: "online", artifact_id: "a1", artifact_url: "https://r/a1", version: 1, expires_at: "2999-01-01T00:00:00Z" });

  const revised = await run({ status: "pending", id: "a1", version: 1 }, { mcp__radius__artifacts_versions_publish: () => answer({ id: "a1", url: "https://r/a1", latest_version: 2 }) });
  assert.deepEqual([revised.published[0][0], revised.published[0][1].slug, revised.recorded.version], ["mcp__radius__artifacts_versions_publish", "a1", 2]);

  const gone = await run({ status: "expired", id: "a1", version: 1 }, {
    mcp__radius__artifacts_versions_publish: () => failure('HTTP 404: {"ok":false,"error":"not_found"}'),
    mcp__radius__artifacts_create: () => answer({ id: "a2", url: "https://r/a2", latest_version: 1 }),
  });
  assert.deepEqual([gone.recorded.status, gone.recorded.artifact_id], ["online", "a2"]);

  const refused = await run({ status: "pending" }, { mcp__radius__artifacts_create: () => failure("HTTP 503") });
  assert.equal(refused.recorded.status, "failed");
  assert.match(refused.recorded.error, /HTTP 503/);
});
