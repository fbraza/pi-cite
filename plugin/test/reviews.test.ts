// What the pane reads of pi-cite's files: parsing a review and the papers, and reading a folder of reviews through a
// machine's files.
import assert from "node:assert/strict";
import { it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { type ReviewFiles, readPapers, readReviews } from "../review-files.ts";
import { parsePapers, parseReview, reviewStatus } from "../reviews.ts";

const review = (name: string, updated_at: string, artifact: object = { status: "pending" }) =>
	JSON.stringify({
		schema_version: 1,
		name,
		topic: `Topic of ${name}`,
		queries: ["q"],
		paper_count: 2,
		files: [],
		created_at: updated_at,
		updated_at,
		artifact,
	});

it("reads a review.json, and nothing that is not one", () => {
	const parsed = parseReview(
		review("a_b_c", "2026-01-01", {
			status: "online",
			url: "https://r/a",
			version: 2,
			expires_at: "2000-01-01T00:00:00Z",
		}),
	);
	assert.deepEqual(
		[parsed?.name, parsed?.paperCount, parsed?.artifact.url, parsed?.artifact.version],
		["a_b_c", 2, "https://r/a", 2],
	);
	assert.equal(reviewStatus(parsed!, new Date("2026-06-01")), "expired");
	assert.equal(reviewStatus(parsed!, new Date("1999-01-01")), "online");
	for (const bad of ["not json", "[]", "{}", JSON.stringify({ name: "x", artifact: { status: "weird" } })]) {
		assert.equal(parseReview(bad), undefined, bad);
	}
});

it("reads the papers of a search_results.json or a bare array, leaving out what has no title", () => {
	const paper = {
		pmid: "1",
		title: "A",
		authors: ["Smith J"],
		year: 2024,
		in_zotero: true,
		pmcid: "PMC1",
		publication_types: ["Review"],
	};
	const [first] = parsePapers(JSON.stringify({ searches: [], papers: [paper, { pmid: "2" }, 3] }))!;
	assert.deepEqual([first?.title, first?.inZotero, first?.inPmc, first?.year], ["A", true, true, 2024]);
	assert.equal(parsePapers(JSON.stringify([paper]))?.length, 1);
	assert.equal(parsePapers("{}"), undefined);
});

/** A machine's files as the reading uses them, from a table of path → text. */
function filesOf(table: Record<string, string>, folders: Record<string, string[]>): ReviewFiles {
	return {
		entry: async ({ folder, name }) => ({ kind: `${folder}/${name}` in folders ? "present" : "absent" }),
		complete: async ({ folder }) => ({
			entries: (folders[folder] ?? []).map((name) => ({ name, kind: "directory" as const })),
		}),
		read: async ({ path }) => {
			const text = table[path];
			if (text === undefined) throw new Error(`no such file: ${path}`);
			return { kind: "text", text };
		},
	};
}

it("lists the reviews of a folder, newest first, and skips folders with no readable review.json", async () => {
	const root = "/p/literature_review";
	const files = filesOf(
		{
			[`${root}/old_review_name/review.json`]: review("old_review_name", "2026-01-01"),
			[`${root}/new_review_name/review.json`]: review("new_review_name", "2026-02-01"),
			[`${root}/broken_one/review.json`]: "{",
		},
		{ [root]: ["old_review_name", "new_review_name", "broken_one", "empty_folder"] },
	);
	const reviews = await readReviews(files, "/p", context);
	assert.deepEqual(
		reviews.map((entry) => entry.review.name),
		["new_review_name", "old_review_name"],
	);
	assert.equal(reviews[0]?.folder, `${root}/new_review_name`);
});

it("finds no reviews in a folder without literature_review", async () => {
	assert.deepEqual(await readReviews(filesOf({}, {}), "/p", context), []);
});

it("reads a review's papers, none when it saved none", async () => {
	const folder = "/p/literature_review/a_b_c";
	const files = filesOf(
		{ [`${folder}/outputs/search_results.json`]: JSON.stringify({ papers: [{ title: "A" }] }) },
		{},
	);
	assert.equal((await readPapers(files, folder, context))?.length, 1);
	assert.equal(await readPapers(files, "/p/literature_review/other", context), undefined);
});
