// Reading the reviews of a folder through a machine's files: literature_review/<name>/review.json for each review, and
// outputs/search_results.json for its papers.

import type { Context } from "@earendil-works/pi-roam/v1";
import { type Paper, parsePapers, parseReview, type Review } from "./reviews.ts";

/** What of a machine's `Files` the reading uses. */
export type ReviewFiles = {
	entry(args: { folder: string; name: string }, ctx: Context): Promise<{ kind: "absent" } | { kind: "present" }>;
	complete(
		args: { folder: string; prefix: string },
		ctx: Context,
	): Promise<{ entries: readonly { name: string; kind: "file" | "directory" }[] }>;
	read(args: { path: string }, ctx: Context): Promise<{ kind: "text"; text: string } | { kind: "download" }>;
};

export type ReviewEntry = { readonly folder: string; readonly review: Review };

const REVIEWS = "literature_review";

/** Each file's text, or `undefined` for a file that is missing or too large to read as text. */
async function textOf(files: ReviewFiles, path: string, ctx: Context): Promise<string | undefined> {
	try {
		const content = await files.read({ path }, ctx);
		return content.kind === "text" ? content.text : undefined;
	} catch {
		return undefined;
	}
}

/** The reviews saved below `folder`, newest first; none when it has no literature_review folder. */
export async function readReviews(files: ReviewFiles, folder: string, ctx: Context): Promise<ReviewEntry[]> {
	if ((await files.entry({ folder, name: REVIEWS }, ctx)).kind === "absent") return [];
	const root = `${folder}/${REVIEWS}`;
	const { entries } = await files.complete({ folder: root, prefix: "" }, ctx);
	const found = await Promise.all(
		entries
			.filter((entry) => entry.kind === "directory")
			.map(async ({ name }) => {
				const text = await textOf(files, `${root}/${name}/review.json`, ctx);
				const review = text === undefined ? undefined : parseReview(text);
				return review === undefined ? [] : [{ folder: `${root}/${name}`, review }];
			}),
	);
	return found.flat().sort((a, b) => b.review.updatedAt.localeCompare(a.review.updatedAt));
}

/** The papers a review's search saved, or `undefined` when it saved none. */
export async function readPapers(files: ReviewFiles, reviewFolder: string, ctx: Context): Promise<Paper[] | undefined> {
	const text = await textOf(files, `${reviewFolder}/outputs/search_results.json`, ctx);
	return text === undefined ? undefined : parsePapers(text);
}
