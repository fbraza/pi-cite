import assert from "node:assert/strict";
import test from "node:test";
import { fetchEuropePmcFulltext } from "../src/core/europe-pmc.ts";
import { searchPubmed } from "../src/core/pubmed.ts";
import { createRequestGate, retryDelayMs } from "../src/core/request-gate.ts";
import { zoteroFetch } from "../src/core/zotero.ts";
import { isolate, mockFetch } from "./helpers.ts";

isolate();
const wait = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms));
/** Requests are timed inside fetch, slightly after the gate starts its interval; a busy machine widens that gap. */
const MEASUREMENT = 40;

test("a gate runs one operation at a time, in order, and continues after a failure", async () => {
  const gate = createRequestGate();
  const log: string[] = [];
  const operation = (name: string) => async () => { log.push(`${name}+`); await wait(2); log.push(`${name}-`); if (name === "b") throw new Error("failed"); };
  const results = await Promise.allSettled(["a", "b", "c"].map(name => gate.run(operation(name))));
  assert.deepEqual(log, ["a+", "a-", "b+", "b-", "c+", "c-"]);
  assert.deepEqual(results.map(result => result.status), ["fulfilled", "rejected", "fulfilled"]);
});

test("a cancelled call never runs or blocks later ones, whether queued, backing off, or stuck", async () => {
  const gate = createRequestGate();
  const cancel = new AbortController();
  let invoked = false;
  const stuck = gate.run(() => new Promise<never>(() => {}), { signal: cancel.signal });
  const queued = gate.run(async () => { invoked = true; }, { signal: cancel.signal });
  const next = gate.run(async () => "next");
  await wait(1);
  cancel.abort();
  await assert.rejects(stuck, /Request aborted/);
  await assert.rejects(queued, /Request aborted/);
  assert.equal(await next, "next");

  gate.defer(60_000);
  const backoff = new AbortController();
  const waiting = gate.run(async () => { invoked = true; }, { signal: backoff.signal });
  await wait(1);
  backoff.abort();
  await assert.rejects(waiting, /Request aborted/);
  assert.equal(invoked, false);
});

test("Retry-After accepts seconds and dates, and ignores anything else", () => {
  const now = Date.parse("2025-01-01T00:00:00Z");
  assert.equal(retryDelayMs("2", now), 2000);
  assert.equal(retryDelayMs("Wed, 01 Jan 2025 00:00:03 GMT", now), 3000);
  for (const value of [null, "", "garbage", "-1", "Tue, 31 Dec 2024 23:59:59 GMT"]) assert.equal(retryDelayMs(value, now), 0);
});

test("NCBI requests are spaced for its limits, faster with a key", async () => {
  const starts: number[] = [];
  mockFetch(() => { starts.push(Date.now()); return Response.json({ esearchresult: { idlist: [], count: "0" } }); });
  const keyed = { credentials: { ncbiApiKey: "key" } };
  await Promise.all([searchPubmed({ query: "1" }, keyed), searchPubmed({ query: "2" }, keyed), searchPubmed({ query: "3" })]);
  assert.ok(starts[1]! - starts[0]! >= 120 - MEASUREMENT);
  assert.ok(starts[2]! - starts[1]! >= 350 - MEASUREMENT);
});

test("every provider holds its next request for the delay a response asks for", async () => {
  const providers: [string, Record<string, string>, () => Promise<unknown>][] = [
    ["NCBI", { "Retry-After": "0.6" }, () => searchPubmed({ query: "x" })],
    ["Zotero", { "Retry-After": "0.05", Backoff: "0.2" }, () => zoteroFetch("https://api.zotero.org/x", { apiKey: "k" })],
    ["Europe PMC", { "Retry-After": "0.2" }, () => fetchEuropePmcFulltext({ identifier: "PMC1" })],
  ];
  for (const [name, headers, call] of providers) {
    const starts: number[] = [];
    mockFetch(() => {
      starts.push(Date.now());
      return starts.length === 1 ? new Response("busy", { status: 429, headers })
        : Response.json({ esearchresult: { idlist: [], count: "0" }, hitCount: 0, resultList: { result: [] } });
    });
    const results = await Promise.allSettled([call(), call()]);
    assert.deepEqual(results.map(result => result.status), ["rejected", "fulfilled"], name);
    assert.equal(starts.length, 2, `${name} must not retry by itself`);
    assert.ok(starts[1]! - starts[0]! >= 1000 * Math.max(...Object.values(headers).map(Number)) - MEASUREMENT, name);
  }
});
