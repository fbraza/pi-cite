---
name: literature
description: Unified literature search, verification, and synthesis workflow for scientific questions. Use when any biological claim needs a verified citation, when reviewing a gene/pathway/disease/drug/target, when surveying the evidence on a question, when checking novelty, or when turning a paper set into a structured hypothesis synthesis.
allowed-tools: read write codemode literature_search pubmed_search zotero_search europe_pmc_fulltext literature_report literature_reviews literature_review_record mcp__cite__*
starting-prompt: Conduct a literature review on my research topic with verified citations, structured synthesis, and a per-paper summary table.
---

# Literature

Go from a question to a cited answer: scope, search, screen, synthesise.

## Rules

- **Never invent a citation.** PMIDs, DOIs, titles, authors, journals and years come from the tools, never from memory.
- **Support claims with text you read**: a complete abstract or a full-text excerpt. Titles and metadata are only for triage.
- **Say what the evidence comes from**: human, animal or in vitro.
- **Use the literature tools**, not a general web search.

## 1. Scope

Settle the question, species, study types and period, and whether the user asked for full text. Ask one short round of questions only if the answer would change the search. Otherwise assume all dates, species and designs, and abstracts only.

## 2. Name the review

Sum up the search as a `review_name`: 3 to 7 lowercase words joined by underscores, such as `nlrp3_inhibition_alzheimers_mouse_models`. Everything is saved in the project folder under `literature_review/<review_name>/outputs/`. The same name updates that review and replaces its report, so call `literature_reviews` first: reuse a name only to redo that review, and give a different question a different name.

## 3. Search

First read `references/calling-the-tools.md` (how to call the tools here) and `references/pubmed-queries.md` (how to write queries that don't miss papers).

- Use `literature_search`. For a review, run 2–4 queries: the topic alone, then narrower ones on its facets (mechanism, intervention, outcome, study type). A single claim needs one. Each returns 20 papers unless you set `max_results`, up to 200.
- Submit at most two searches at a time, then merge the results by PMID.
- Log each exact query, its count, warnings and failures, and the number of papers after merging in `search_log.md`.

**Zotero.** With a Zotero key set, `literature_search` marks papers the user owns with `in_zotero: true`. `false` means the whole library was checked; no value means unknown, so don't call it missing. If `providers.zotero` gives a reason, log it, and search again if the library was still being read. `zotero_search` searches the library itself.

## 4. Screen

- Rank by relevance, then study design, then date. Synthesise the top 20 unless the user wants more.
- Keep papers that test the question, not ones that only mention it.
- Drop papers whose `publication_types` include `Retracted Publication`, and say so. Label preprints.

## 5. Full text, only if the user asked

Call `europe_pmc_fulltext` for the 5 most important papers, never more than 10, by PMCID, else DOI, else PMID. It returns excerpts of open-access papers, so call them excerpts, not the full paper.

- If a paper is unavailable or fails, use its abstract.
- Log the identifier, licence, source URL, sections, and whether the text was truncated or why it was missing.
- Give every paper an `evidence_source`, such as `Europe PMC OA full-text excerpt` or `PubMed abstract (fallback)`.

## 6. Synthesise and report

The review is yours to write: the tool only counts papers and builds a table. Write it for the user's question, from the abstracts or excerpts you read, as one Markdown document. The ones that served well had:

- A title, the **scope** (what was asked and what was left out), and a **bottom line** that answers the question in a few numbered points, each with its citations.
- **Evidence grading**: what you read in full and what only as an abstract, and what causal, associative, descriptive and review mean in your tables.
- A section per sub-question or theme, each opening with a short answer, then a table of the papers it rests on (PMID, first author, year, journal, species or model, read status, the finding and its direction).
- Where the user gave their own data or hypothesis, a separate section that maps the literature onto it and says it is inference, not validation.
- **Gaps**, **residual risks** and a short **search log** (queries, what was not covered, which papers are in Zotero).

Number the citations `[1, 2]` to match the order of the papers in your call, which is the table's `#` column. Say where studies agree, where they contradict each other, and what remains untested. When useful, add hypotheses, separating the authors' from your own.

1. Write the review first.
2. Call `literature_report` with the `review_name`, the screened papers in citation order, the `topic`, the `queries` you ran, and your review as `synthesis_markdown`. It writes `literature_report.md` (your review, then the generated summary and per-paper table as an appendix), `paper_summary_table.csv` and `analysis_object.json` to `outputs/`, and a `review.json` beside it. If the user asked for full text, set `full_text_requested: true`.
3. To change the review later, call `literature_report` again with the new text: editing `literature_report.md` by hand is lost the next time it is written.
4. Publish the report if Radius is available (section 7), then tell the user which folder and files you wrote.

The appendix table gives each paper's study type, evidence rating, experiment type, model system, assay or endpoint, and finding. They come from publication types and keywords in the abstract, so check them against what you read; pass corrected `experiments` to replace the experiment details.

## 7. Publish, only when Radius is available

Do this only if you have the Radius tools `mcp__radius__artifacts_create` and `mcp__radius__artifacts_versions_publish`. Without them the review stays local, which is complete: say nothing about Radius.

1. Once the report is written with your synthesis, publish `literature_report.md` as Markdown with `visibility: "private"` and the review's topic as the `title`. In code mode, read the file and publish it in one script, so the text does not pass through your context. `read` returns at most 2000 lines or 50 KB a call without saying so, so the script must read on to the end: use the one under "Publish to Radius" in `references/calling-the-tools.md`.
2. First time: `artifacts_create`. If the review already has an artifact `id` (in `literature_reviews`): `artifacts_versions_publish` with that id as `slug`, and a `note` saying what changed. If Radius answers `not_found` (the artifact is gone), create a new one.
3. Record the outcome with `literature_review_record`: `online` with `artifact_id` (`artifact.id`), `artifact_url` (`artifact.url`), `version` (`artifact.latest_version`) and `expires_at`; or `failed` with the error. Don't retry in a loop: tell the user, and the review is listed as `failed`.
4. Reports expire on Radius (`expires_at`). The local files are the record; publish again to renew.

To catch up, call `literature_reviews` with `unsynced: true` when the user asks about earlier reviews, or at the start of a literature task. Offer to publish what is missing, and publish each one the same way once they agree.

## Weighing evidence

| Strength | Evidence |
|---|---|
| High | Meta-analyses, systematic reviews, replicated or large human studies |
| Moderate | Strong animal studies, or the same finding across several models |
| Preliminary | Single studies, preprints, in vitro or computational results without follow-up, and animal results used for a claim about humans |

Judge the design, not whether the full text was available; the table's own rating is only a first guess from keywords. Don't present a correlation as a cause, and say so when a claim goes against most of the evidence.
