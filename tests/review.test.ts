import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import test from "node:test";
import { checkReviewName, readReview, reviewStatus } from "../src/core/report/review.ts";
import { listLiteratureReviews, recordLiteratureReview } from "../src/core/report/review-tools.ts";
import { writeLiteratureReport } from "../src/core/report/write.ts";
import { withDirectory } from "./helpers.ts";

const NAME = "nlrp3_inhibition_alzheimers_mouse_models";
const papers = [{ pmid: "1", title: "Example paper" }, { pmid: "2", title: "Another paper" }];
const online = { review_name: NAME, status: "online", artifact_id: "art1", artifact_url: "https://radius.example/a/art1", version: 1 } as const;

const report = (cwd: string, extra = {}) => writeLiteratureReport({ papers, review_name: NAME, topic: "NLRP3 in AD", queries: ["q1"], ...extra }, { cwd });
const info = (cwd: string) => join(cwd, "literature_review", NAME, ".INFO");

test("a review name is 3 to 7 lowercase words joined by underscores", () => {
  for (const name of [NAME, "a_b_c", "one_two_three_four_five_six_seven"]) checkReviewName(name);
  for (const name of ["two_words", "Has_Upper_Case", "has-dashes-here", "one_two_three_four_five_six_seven_eight", "../escape_the_folder", "double__underscore_here", ""]) {
    assert.throws(() => checkReviewName(name), /review_name must be/, name);
  }
});

test("a report goes to literature_review/<name>/outputs with a review.json and an .INFO", async () => {
  await withDirectory(async cwd => {
    const result = await report(cwd, { mode: "preclinical" });
    const folder = join(cwd, "literature_review", NAME);
    assert.equal(result.output_dir, join(folder, "outputs"));
    assert.equal(result.files["literature_report.md"], join(folder, "outputs", "literature_report.md"));
    assert.deepEqual([result.review?.folder, result.review?.status], [folder, "pending"]);

    const review = await readReview(folder);
    assert.deepEqual(
      [review?.name, review?.topic, review?.mode, review?.queries, review?.paper_count, review?.artifact],
      [NAME, "NLRP3 in AD", "preclinical", ["q1"], 2, { status: "pending" }],
    );
    assert.ok(review?.files.includes("outputs/paper_summary_table.csv"));
    assert.match(await readFile(info(cwd), "utf8"), /not online: pending/);
  });
});

test("a bad name, or both ways to name the folder, write nothing", async () => {
  await withDirectory(async cwd => {
    await assert.rejects(report(cwd, { review_name: "too_short" }), /review_name must be/);
    await assert.rejects(report(cwd, { output_dir: "old" }), /not both/);
    await assert.rejects(writeLiteratureReport({ papers }, { cwd }), /Give review_name/);
    await assert.rejects(writeLiteratureReport({ papers, review_name: NAME }, {}), /Give base_dir/);
    assert.equal(existsSync(join(cwd, "literature_review")), false);
    assert.equal(existsSync(join(cwd, "old")), false);
  });
});

test("base_dir picks the project folder, and the report topic defaults to the name", async () => {
  await withDirectory(async cwd => {
    const result = await writeLiteratureReport({ papers, review_name: NAME, base_dir: cwd }, {});
    assert.equal(result.review?.review.topic, NAME.replaceAll("_", " "));
    assert.ok(existsSync(join(cwd, "literature_review", NAME, "review.json")));
  });
});

test("recording an upload updates review.json and removes the .INFO", async () => {
  await withDirectory(async cwd => {
    await report(cwd);
    const { review } = await recordLiteratureReview({ ...online, expires_at: "2999-01-01T00:00:00Z" }, cwd);
    assert.equal(review.status, "online");
    assert.deepEqual(
      [review.review.artifact.id, review.review.artifact.url, review.review.artifact.version, typeof review.review.artifact.uploaded_at],
      ["art1", "https://radius.example/a/art1", 1, "string"],
    );
    assert.equal(existsSync(info(cwd)), false);
  });
});

test("a failed upload keeps the artifact id for the next version, and leaves the .INFO", async () => {
  await withDirectory(async cwd => {
    await report(cwd);
    await recordLiteratureReview(online, cwd);
    const { review } = await recordLiteratureReview({ review_name: NAME, status: "failed", error: "HTTP 503" }, cwd);
    assert.deepEqual([review.status, review.review.artifact.id, review.review.artifact.error], ["failed", "art1", "HTTP 503"]);
    assert.match(await readFile(info(cwd), "utf8"), /not online: failed \(HTTP 503\)/);
  });
});

test("a new report for the same name updates the review, and makes the online artifact pending", async () => {
  await withDirectory(async cwd => {
    await report(cwd);
    const first = await readReview(join(cwd, "literature_review", NAME));
    await recordLiteratureReview(online, cwd);
    const again = await report(cwd, { papers: [papers[0]] });
    const review = again.review!.review;
    assert.deepEqual([again.review!.status, review.paper_count, review.created_at], ["pending", 1, first!.created_at]);
    assert.deepEqual([review.artifact.status, review.artifact.id, review.artifact.version], ["pending", "art1", 1]);
    assert.ok(existsSync(info(cwd)));
  });
});

test("an online artifact reads as expired once its time has passed", async () => {
  await withDirectory(async cwd => {
    await report(cwd);
    const { review } = await recordLiteratureReview({ ...online, expires_at: "2000-01-01T00:00:00Z" }, cwd);
    assert.equal(review.status, "expired");
    assert.equal(reviewStatus(review.review, new Date("1999-01-01")), "online");
  });
});

test("recording needs the right fields and an existing review", async () => {
  await withDirectory(async cwd => {
    await assert.rejects(recordLiteratureReview(online, cwd), /No review named/);
    await report(cwd);
    await assert.rejects(recordLiteratureReview({ review_name: NAME, status: "failed" }, cwd), /Give error/);
    await assert.rejects(recordLiteratureReview({ review_name: NAME, status: "online" }, cwd), /Give artifact_id/);
    await assert.rejects(recordLiteratureReview({ ...online, review_name: "too_short" }, cwd), /review_name must be/);
  });
});

test("literature_reviews lists the reviews and filters the ones not online", async () => {
  await withDirectory(async cwd => {
    assert.deepEqual(await listLiteratureReviews({}, cwd), { reviews: [], problems: [] });
    const other = "trained_immunity_in_transplantation";
    await report(cwd);
    await report(cwd, { review_name: other });
    await recordLiteratureReview(online, cwd);

    const all = await listLiteratureReviews({}, cwd);
    assert.deepEqual(all.reviews.map(({ review }) => review.name).sort(), [NAME, other].sort());
    const unsynced = await listLiteratureReviews({ unsynced: true }, cwd);
    assert.deepEqual(unsynced.reviews.map(({ review }) => review.name), [other]);
  });
});

test("a review.json that cannot be read is reported and the others are still listed", async () => {
  await withDirectory(async cwd => {
    await report(cwd);
    const broken = join(cwd, "literature_review", "broken_review_folder");
    await mkdir(broken, { recursive: true });
    await writeFile(join(broken, "review.json"), '{"name": 1}');
    await writeFile(join(cwd, "literature_review", ".DS_Store"), "");
    const { reviews, problems } = await listLiteratureReviews({}, cwd);
    assert.equal(reviews.length, 1);
    assert.equal(problems.length, 1);
    assert.match(problems[0]!, /broken_review_folder.review\.json is not a valid review\.json \(\/: must have required properties/);
  });
});

test("a bad expires_at is refused, since it would read online forever", async () => {
  await withDirectory(async cwd => {
    await report(cwd);
    await assert.rejects(recordLiteratureReview({ ...online, expires_at: "in 30 days" }, cwd), /expires_at must be a date/);
  });
});

test("an expired review is listed as not online, newest review first", async () => {
  await withDirectory(async cwd => {
    await report(cwd, { review_name: "first_review_of_the_pair" });
    await report(cwd);
    await recordLiteratureReview({ ...online, expires_at: "2000-01-01T00:00:00Z" }, cwd);
    const { reviews } = await listLiteratureReviews({ unsynced: true }, cwd);
    assert.deepEqual(reviews.map(entry => [entry.review.name, entry.status]), [[NAME, "expired"], ["first_review_of_the_pair", "pending"]]);
  });
});

test("a review.json that cannot be read stops the report before it writes anything", async () => {
  await withDirectory(async cwd => {
    const folder = join(cwd, "literature_review", NAME);
    await mkdir(folder, { recursive: true });
    await writeFile(join(folder, "review.json"), "{ not json");
    await assert.rejects(report(cwd), /review\.json is not valid JSON/);
    assert.equal(existsSync(join(folder, "outputs")), false);
    await writeFile(join(folder, "review.json"), JSON.stringify({ name: NAME, notes: "added by hand" }));
    await assert.rejects(report(cwd), /not a valid review\.json/);
  });
});

test("saving a review leaves no temporary file behind", async () => {
  await withDirectory(async cwd => {
    await report(cwd);
    await recordLiteratureReview(online, cwd);
    assert.equal(existsSync(join(cwd, "literature_review", NAME, "review.json.tmp")), false);
  });
});
