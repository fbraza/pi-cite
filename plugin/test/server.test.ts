// The library on a real server, This device its machine (`server.ts`): a person with Use finds the reviews below a
// folder and pages through a review's papers; the machine's own listing does the walk; anyone else is refused.
import assert from "node:assert/strict";
import { cp, mkdir, mkdtemp, readdir, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	BACKGROUND_CONTEXT as context,
	type PiRoamPrincipal,
	until,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { type MachineId, ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { OneThing, Things } from "@earendil-works/pi-roam/v1/server";
import { person, type TestServer, testServer, within } from "@earendil-works/pi-roam/v1/testing";
import { Library } from "../contract.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));

/** The plugin's own files in a folder of their own: the server refuses a plugin folder holding others (node_modules). */
async function pluginCopy(): Promise<string> {
	const copy = join(await realpath(await mkdtemp(join(tmpdir(), "pi-cite-plugin-"))), "pi-cite");
	await mkdir(copy);
	for (const name of await readdir(ROOT))
		if (/\.(ts|tsx|css|json)$/.test(name) && name !== "package-lock.json")
			await cp(join(ROOT, name), join(copy, name));
	return copy;
}
let plugin: string;

let t: TestServer;
let device: MachineId;
let pi: WorkspaceId;
let folder: string;

beforeEach(async () => {
	plugin = await pluginCopy();
	t = await testServer({ plugins: [plugin] }, context);
	({ device, pi } = await t.host.root(async (ctx) => {
		const one = await ctx.get(OneThing, { kind: ThisDevice.name });
		const machine = (await until(one.thing, (thing) => thing !== "", within("This device", ctx))) as MachineId;
		return { device: machine, pi: await (await ctx.get(Things, {})).pi({}, ctx) };
	}, context));
	folder = await realpath(await mkdtemp(join(tmpdir(), "pi-cite-server-")));
	const review = join(folder, "results/literature_review/big_review_name");
	await mkdir(join(review, "outputs"), { recursive: true });
	await writeFile(
		join(review, "review.json"),
		JSON.stringify({
			schema_version: 1,
			name: "big_review_name",
			topic: "A big review",
			queries: [],
			paper_count: 60,
			files: [],
			created_at: "2026-01-01T00:00:00Z",
			updated_at: "2026-01-01T00:00:00Z",
			artifact: { status: "pending" },
		}),
	);
	await writeFile(
		join(review, "outputs/search_results.json"),
		JSON.stringify({
			papers: Array.from({ length: 60 }, (_, at) => ({ pmid: String(at + 1), title: `Paper ${at + 1}` })),
		}),
	);
});

afterEach(async () => {
	await t?.close(context);
	await rm(folder, { recursive: true, force: true });
	await rm(join(plugin, ".."), { recursive: true, force: true });
});

type Calls = {
	reviews(args: {
		folder: string;
	}): Promise<{ reviews: { folder: string; where: string; review: { name: string } }[] }>;
	papers(args: {
		review: string;
		offset: number;
		limit: number;
	}): Promise<{ kind: string; total: number; papers: { title: string }[] }>;
};

/** The library as `who` calls it from Pi, This device its machine. */
function library<T>(who: PiRoamPrincipal, call: (calls: Calls) => Promise<T>): Promise<T> {
	return t.host.root(
		async (ctx) => {
			const held = await ctx.get(Library, { workspace: pi, machine: device });
			return call({ reviews: (args) => held.reviews(args, ctx), papers: (args) => held.papers(args, ctx) });
		},
		context,
		{ principal: who },
	);
}

it("finds the reviews below a folder and pages through a review's papers for a person with Use", async () => {
	const ann = await person(t, { name: "Ann", in: [pi] }, context);
	const found = await library(ann, (l) => l.reviews({ folder }));
	assert.deepEqual(
		found.reviews.map((entry) => [entry.review.name, entry.where]),
		[["big_review_name", "results"]],
	);
	const review = found.reviews[0]!.folder;
	const first = await library(ann, (l) => l.papers({ review, offset: 0, limit: 25 }));
	assert.deepEqual(
		[first.kind, first.total, first.papers.length, first.papers[0]?.title],
		["papers", 60, 25, "Paper 1"],
	);
	const last = await library(ann, (l) => l.papers({ review, offset: 50, limit: 25 }));
	assert.deepEqual(
		last.papers.map((paper) => paper.title),
		Array.from({ length: 10 }, (_, at) => `Paper ${at + 51}`),
	);
});

it("refuses a person without a role in the place", async () => {
	const ben = await person(t, { name: "Ben", in: [] }, context);
	await assert.rejects(library(ben, (l) => l.reviews({ folder })));
});
