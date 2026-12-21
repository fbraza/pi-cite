import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import test from "node:test";
import { credentialsFromEnv } from "../src/core/context.ts";

test("core imports no host and never reads the environment", async () => {
  const root = new URL("../src/core/", import.meta.url);
  for (const file of (await readdir(root, { recursive: true })).filter(file => file.endsWith(".ts"))) {
    const source = await readFile(new URL(file, root), "utf8");
    assert.doesNotMatch(source, /process\.env/, file);
    for (const [, specifier] of source.matchAll(/from "([^"]+)"/g)) {
      if (specifier!.startsWith(".")) assert.ok(new URL(specifier!, new URL(file, root)).href.startsWith(root.href), `${file}: ${specifier}`);
      else assert.match(specifier!, /^(node:|typebox)/, file);
    }
  }
});

test("credentials come only from fixed variables", () => {
  assert.deepEqual(credentialsFromEnv({ NCBI_API_KEY: " ncbi ", ZOTERO_USER_ID: "7", OTHER_KEY: "x" }), { ncbiApiKey: "ncbi" });
  assert.deepEqual(credentialsFromEnv({ ZOTERO_API_KEY: "z", ZOTERO_LIBRARY: "Group", ZOTERO_GROUP_ID: "9" }).zotero,
    { apiKey: "z", library: "group", groupId: "9", userId: undefined });
});
