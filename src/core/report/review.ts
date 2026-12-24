/**
 * A review is a folder, literature_review/<name>/, with the report files in outputs/ and a review.json that says
 * what the review is and whether its report is online as a Radius artifact. The server never talks to Radius: the agent
 * publishes, then records the result here.
 */
import { readdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { Type, type Static } from "typebox";
import { Value } from "typebox/value";

export const REVIEW_FOLDER = "literature_review";

/** 3 to 7 words of lowercase letters and digits, joined by underscores. */
const REVIEW_NAME = /^[a-z0-9]+(_[a-z0-9]+){2,6}$/;

export function checkReviewName(name: string): void {
  if (name.length > 80 || !REVIEW_NAME.test(name)) {
    throw new Error(
      `review_name must be 3 to 7 words of lowercase letters and digits joined by underscores, `
      + `such as nlrp3_inhibition_alzheimers_mouse_models (got "${name}")`,
    );
  }
}

const OPTIONAL_TEXT = Type.Optional(Type.String());

/** Where the report is online. "pending": not published, or changed since. The id of an earlier publish is kept, so the next one is a new version. */
export const ARTIFACT_SCHEMA = Type.Object({
  status: Type.Union([Type.Literal("pending"), Type.Literal("online"), Type.Literal("failed")]),
  id: OPTIONAL_TEXT,
  url: OPTIONAL_TEXT,
  version: Type.Optional(Type.Integer({ minimum: 1 })),
  uploaded_at: OPTIONAL_TEXT,
  expires_at: OPTIONAL_TEXT,
  error: OPTIONAL_TEXT,
}, { additionalProperties: false });

export const REVIEW_SCHEMA = Type.Object({
  schema_version: Type.Literal(1),
  name: Type.String(),
  topic: Type.String(),
  mode: Type.Union([Type.Literal("general"), Type.Literal("preclinical")]),
  queries: Type.Array(Type.String()),
  paper_count: Type.Integer({ minimum: 0 }),
  files: Type.Array(Type.String({ description: "Paths relative to the review folder." })),
  created_at: Type.String(),
  updated_at: Type.String(),
  artifact: ARTIFACT_SCHEMA,
}, { additionalProperties: false });

export type Review = Static<typeof REVIEW_SCHEMA>;

/** The stored status, plus "expired": online, but past expires_at. */
export const REVIEW_STATUS_SCHEMA = Type.Union([
  Type.Literal("pending"), Type.Literal("online"), Type.Literal("failed"), Type.Literal("expired"),
]);
export type ReviewStatus = Static<typeof REVIEW_STATUS_SCHEMA>;

/** A review with where it lives and its status now. */
export const REVIEW_ENTRY_SCHEMA = Type.Object({
  folder: Type.String({ description: "Absolute path of the review folder." }),
  status: REVIEW_STATUS_SCHEMA,
  review: REVIEW_SCHEMA,
}, { additionalProperties: false });
export type ReviewEntry = Static<typeof REVIEW_ENTRY_SCHEMA>;

export function reviewStatus(review: Review, now = new Date()): ReviewStatus {
  const { status, expires_at } = review.artifact;
  return status === "online" && expires_at !== undefined && Date.parse(expires_at) <= now.getTime() ? "expired" : status;
}

export function reviewFolder(baseDir: string, name: string): string {
  checkReviewName(name);
  return join(baseDir, REVIEW_FOLDER, name);
}

export async function readReview(folder: string): Promise<Review | undefined> {
  const path = join(folder, "review.json");
  let text: string;
  try {
    text = await readFile(path, "utf8");
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === "ENOENT" || code === "ENOTDIR") return undefined;
    throw error;
  }
  let review: unknown;
  try {
    review = JSON.parse(text);
  } catch {
    throw new Error(`${path} is not valid JSON`);
  }
  if (!Value.Check(REVIEW_SCHEMA, review)) {
    const [first] = [...Value.Errors(REVIEW_SCHEMA, review)];
    throw new Error(`${path} is not a valid review.json${first ? ` (${first.instancePath || "/"}: ${first.message})` : ""}`);
  }
  return review;
}

/** review.json is the source of truth; .INFO only tells someone browsing the folder that the report is not online. */
async function saveReview(folder: string, review: Review, now: Date): Promise<ReviewEntry> {
  const status = reviewStatus(review, now);
  // Written aside and renamed, so a reader never sees half a file.
  const path = join(folder, "review.json");
  await writeFile(`${path}.tmp`, JSON.stringify(review, null, 2) + "\n", "utf8");
  await rename(`${path}.tmp`, path);
  const info = join(folder, ".INFO");
  if (status === "online") {
    await rm(info, { force: true });
  } else {
    const error = review.artifact.error ? ` (${review.artifact.error})` : "";
    await writeFile(info, `Radius artifact not online: ${status}${error}.\nThe report in outputs/ is complete and local. Publish it, then record the result with literature_review_record.\n`, "utf8");
  }
  return { folder, status, review };
}

/** A review folder to write to, and the review already in it, if any. Opening writes nothing, so a bad name or manifest stops a report before its files. */
export type OpenReview = { name: string; folder: string; earlier: Review | undefined };

export async function openReview(baseDir: string, name: string): Promise<OpenReview> {
  const folder = reviewFolder(baseDir, name);
  return { name, folder, earlier: await readReview(folder) };
}

export type SavedReport = Pick<Review, "topic" | "mode" | "queries" | "paper_count" | "files">;

/** Called after the report files are written. A new report makes the published one out of date, so the artifact goes back to pending. */
export async function saveReport({ name, folder, earlier }: OpenReview, report: SavedReport, now = new Date()): Promise<ReviewEntry> {
  const timestamp = now.toISOString();
  return saveReview(folder, {
    schema_version: 1,
    name,
    ...report,
    created_at: earlier?.created_at ?? timestamp,
    updated_at: timestamp,
    artifact: { ...earlier?.artifact, status: "pending", error: undefined },
  }, now);
}

export type ArtifactOutcome =
  | { status: "online"; id: string; url: string; version: number; expires_at?: string }
  | { status: "failed"; error: string };

export async function recordArtifact(baseDir: string, name: string, outcome: ArtifactOutcome, now = new Date()): Promise<ReviewEntry> {
  const folder = reviewFolder(baseDir, name);
  const review = await readReview(folder);
  if (!review) throw new Error(`No review named ${name} in ${join(baseDir, REVIEW_FOLDER)}: write it with literature_report first`);
  const artifact: Review["artifact"] = outcome.status === "online"
    ? { ...outcome, uploaded_at: now.toISOString() }
    : { ...review.artifact, status: "failed", error: outcome.error };
  return saveReview(folder, { ...review, artifact }, now);
}

/** Every review in baseDir, newest first. A folder whose review.json is unreadable is reported, not hidden. */
export async function listReviews(baseDir: string, now = new Date()): Promise<{ reviews: ReviewEntry[]; problems: string[] }> {
  const root = join(baseDir, REVIEW_FOLDER);
  const names = await readdir(root).catch((error: NodeJS.ErrnoException) => {
    if (error.code === "ENOENT") return [];
    throw error;
  });
  const reviews: ReviewEntry[] = [];
  const problems: string[] = [];
  for (const name of names.sort()) {
    const folder = join(root, name);
    try {
      const review = await readReview(folder);
      if (review) reviews.push({ folder, status: reviewStatus(review, now), review });
    } catch (error) {
      problems.push(error instanceof Error ? error.message : String(error));
    }
  }
  reviews.sort((a, b) => b.review.updated_at.localeCompare(a.review.updated_at));
  return { reviews, problems };
}
