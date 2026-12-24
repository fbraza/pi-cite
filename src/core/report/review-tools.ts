import { Type, type Static } from "typebox";
import { LITERATURE_REVIEWS_OUTPUT, LITERATURE_REVIEW_RECORD_OUTPUT } from "../output-schemas.ts";
import { resolveBaseDir } from "./paths.ts";
import { listReviews, recordArtifact } from "./review.ts";

const BASE_DIR = Type.Optional(Type.String({
  description: "Project folder that holds literature_review/ (default: the working directory; relative paths resolve from it).",
}));

export const LITERATURE_REVIEWS_PARAMS = Type.Object({
  base_dir: BASE_DIR,
  unsynced: Type.Optional(Type.Boolean({
    description: "Only reviews whose report is not online: pending, failed or expired.",
  })),
}, { additionalProperties: false });

export async function listLiteratureReviews(
  params: Static<typeof LITERATURE_REVIEWS_PARAMS>,
  cwd: string | undefined,
): Promise<Static<typeof LITERATURE_REVIEWS_OUTPUT>> {
  const { reviews, problems } = await listReviews(resolveBaseDir(cwd, params.base_dir));
  return { reviews: params.unsynced ? reviews.filter(({ status }) => status !== "online") : reviews, problems };
}

export const LITERATURE_REVIEW_RECORD_PARAMS = Type.Object({
  review_name: Type.String({ description: "The review's name, as literature_reviews lists it." }),
  base_dir: BASE_DIR,
  status: Type.Union([Type.Literal("online"), Type.Literal("failed")], {
    description: "online: the report was published (give artifact_id, artifact_url and version). failed: it was not (give error).",
  }),
  artifact_id: Type.Optional(Type.String({ description: "The artifact's id, so the next publish is a new version of it." })),
  artifact_url: Type.Optional(Type.String()),
  version: Type.Optional(Type.Integer({ minimum: 1, description: "The artifact version just published." })),
  expires_at: Type.Optional(Type.String({ description: "When the artifact expires (ISO 8601)." })),
  error: Type.Optional(Type.String({ description: "Why the publish failed." })),
}, { additionalProperties: false });

export async function recordLiteratureReview(
  params: Static<typeof LITERATURE_REVIEW_RECORD_PARAMS>,
  cwd: string | undefined,
): Promise<Static<typeof LITERATURE_REVIEW_RECORD_OUTPUT>> {
  const { review_name, status, artifact_id, artifact_url, version, expires_at, error } = params;
  const baseDir = resolveBaseDir(cwd, params.base_dir);
  if (expires_at !== undefined && Number.isNaN(Date.parse(expires_at))) {
    throw new Error(`expires_at must be a date such as 2027-03-24T21:27:43Z (got "${expires_at}")`);
  }
  if (status === "failed") {
    if (!error) throw new Error("Give error when status is failed");
    return { review: await recordArtifact(baseDir, review_name, { status, error }) };
  }
  if (!artifact_id || !artifact_url || version === undefined) {
    throw new Error("Give artifact_id, artifact_url and version when status is online");
  }
  return { review: await recordArtifact(baseDir, review_name, { status, id: artifact_id, url: artifact_url, version, expires_at }) };
}
