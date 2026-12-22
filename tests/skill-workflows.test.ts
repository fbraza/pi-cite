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
