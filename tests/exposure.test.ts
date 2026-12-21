import assert from "node:assert/strict";
import { tmpdir } from "node:os";
import test from "node:test";
import { SessionManager, type AgentSession } from "@earendil-works/pi-coding-agent";
import { LITERATURE_TOOL_NAMES } from "../src/core/tool-metadata.ts";
import { isolate, withPi } from "./helpers.ts";

isolate();
const all = [...LITERATURE_TOOL_NAMES];
const isLiterature = (name: string) => all.some(tool => tool === name);
/** Literature tools the model sees directly. */
const direct = (session: AgentSession) => session.getActiveToolNames().filter(isLiterature);
/** Literature tools reachable at all, directly or from codemode scripts. */
const callable = (session: AgentSession) => session.getCallableToolNames().filter(isLiterature);
const without = (session: AgentSession, ...names: string[]) => session.getActiveToolNames().filter(name => !names.includes(name));
/** Changes the active tools, then reloads, which is when the extension reconciles. */
async function select(session: AgentSession, names: string[]) { session.setActiveToolsByName(names); await session.reload(); }

test("tools are direct by default, and move into codemode when it is active", async () => {
  await withPi({}, async ({ session }) => {
    assert.deepEqual(direct(session), all);
    const others = without(session, ...all);
    await select(session, [...session.getActiveToolNames(), "codemode"]);
    assert.deepEqual([direct(session), callable(session)], [[], all]);
    await select(session, without(session, "codemode"));
    assert.deepEqual(direct(session), all);
    assert.deepEqual(without(session, ...all), others, "Other tools are left alone");
    const entries = session.sessionManager.getBranch().length;
    await session.reload();
    assert.equal(session.sessionManager.getBranch().length, entries, "Nothing changed, so nothing is saved");
  });
});

test("command-line tool lists and exclusions win", async () => {
  await withPi({ tools: ["codemode", "pubmed_search"] }, async ({ session }) => assert.deepEqual(callable(session), ["pubmed_search"]));
  await withPi({ noTools: "all" }, async ({ session }) => assert.deepEqual(session.getActiveToolNames(), []));
  await withPi({ defaultTools: ["+codemode"], excludeTools: ["pubmed_search"] }, async ({ session }) =>
    assert.deepEqual(callable(session), all.filter(name => name !== "pubmed_search")));
});

test("settings can turn a tool off or pin it, until someone changes it by hand", async () => {
  await withPi({ defaultTools: ["+codemode", "-pubmed_search", "+zotero_search"] }, async ({ session, resume }) => {
    assert.deepEqual(direct(session), ["zotero_search"]);
    assert.ok(!callable(session).includes("pubmed_search"));
    await select(session, [...without(session, "zotero_search"), "pubmed_search"]);
    const resumed = await resume();
    assert.deepEqual(direct(resumed), ["pubmed_search"], "Unchanged settings must not undo the choice");
  });
});

test("a tool turned off by hand stays off across codemode, reload and resume", async () => {
  await withPi({}, async ({ session, resume }) => {
    const rest = all.filter(name => name !== "pubmed_search");
    await select(session, without(session, "pubmed_search"));
    assert.deepEqual(direct(session), rest);
    await select(session, [...session.getActiveToolNames(), "codemode"]);
    assert.deepEqual(callable(session), rest);
    const resumed = await resume();
    assert.ok(!callable(resumed).includes("pubmed_search"));
  });
});

test("each conversation branch keeps its own choices", async () => {
  const manager = SessionManager.inMemory(tmpdir());
  await withPi({ manager }, async ({ session }) => {
    const before = manager.getLeafId()!;
    await select(session, without(session, "pubmed_search"));
    const after = manager.getLeafId()!;
    await session.navigateTree(before);
    assert.ok(direct(session).includes("pubmed_search"));
    await session.navigateTree(after);
    assert.ok(!direct(session).includes("pubmed_search"));
  });
});

test("choices saved before literature_report existed still apply, and it starts as automatic", async () => {
  const manager = SessionManager.inMemory(tmpdir());
  manager.appendCustomEntry("pi-cite-exposure", {
    version: 1, configured: {}, active: ["pubmed_search"],
    preferences: { literature_search: "auto", pubmed_search: "enabled", zotero_search: "disabled", europe_pmc_fulltext: "auto" },
  });
  await withPi({ manager }, async ({ session }) => assert.deepEqual(direct(session).sort(), all.filter(name => name !== "zotero_search").sort()));
});
