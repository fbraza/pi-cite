---
name: literature
description: Unified literature search, verification, and synthesis workflow for scientific questions. Use when any biological claim needs a verified citation, when reviewing a gene/pathway/disease/drug/target, when surveying preclinical evidence for a target in a disease, when checking novelty, or when turning a paper set into a structured hypothesis synthesis.
allowed-tools: read write codemode literature_search pubmed_search zotero_search europe_pmc_fulltext literature_report mcp__cite__*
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

## 2. Folder

Save everything in a new folder, `results/literature_review/<subject>/`, with a short snake_case subject such as `trained_immunity_in_transplantation`. Never reuse or overwrite an earlier review's folder: choose a more specific subject.

## 3. Search

First read `references/calling-the-tools.md` (how to call the tools here) and `references/pubmed-queries.md` (how to write queries that don't miss papers).

- Use `literature_search`. For a review, run 2–4 queries: the topic alone, then narrower ones on its facets (mechanism, intervention, outcome, study type). A single claim needs one. Each returns 20 papers unless you set `max_results`, up to 200.
- Submit at most two searches at a time, then merge the results by PMID.
- Log each exact query, its count, warnings and failures, and the number of papers after merging in `search_log.md`.

**Zotero.** With a Zotero key set, `literature_search` marks papers the user owns with `in_zotero: true`. `false` means the whole library was checked; no value means unknown, so don't call it missing. If `providers.zotero` gives a reason, log it, and search again if the library was still being read. `zotero_search` searches the library itself.

## 4. Screen

- Rank by relevance, then study design, then date. Synthesise the top 20 unless the user wants more.
- For preclinical questions, keep studies that perturb the target.
- Drop papers whose `publication_types` include `Retracted Publication`, and say so. Label preprints.

## 5. Full text, only if the user asked

Call `europe_pmc_fulltext` for the 5 most important papers, never more than 10, by PMCID, else DOI, else PMID. It returns excerpts of open-access papers, so call them excerpts, not the full paper.

- If a paper is unavailable or fails, use its abstract.
- Log the identifier, licence, source URL, sections, and whether the text was truncated or why it was missing.
- Give every paper an `evidence_source`, such as `Europe PMC OA full-text excerpt` or `PubMed abstract (fallback)`.

## 6. Synthesise and report

1. Call `literature_report` with the folder and the screened papers in citation order. It writes `literature_report.md`, `paper_summary_table.csv` and `analysis_object.json`. If the user asked for full text, set `full_text_requested: true`.
2. Write your synthesis into `literature_report.md`, between the generated summary and the table, with numbered citations such as `[1, 2]` that match the table's `#` column. Leave the table as generated.
3. Tell the user which folder and files you wrote.

Say where studies agree, where they contradict each other, and what remains untested. When useful, add hypotheses, separating the authors' from your own.

For a preclinical review, `mode: "preclinical"` adds the experiment type, model, assay and finding of each paper. These come from keywords in the abstract, so check them; pass corrected `experiments` to replace them.

## Weighing evidence

| Strength | Evidence |
|---|---|
| High | Meta-analyses, systematic reviews, replicated or large human studies |
| Moderate | Strong animal studies, or the same finding across several models |
| Preliminary | Single studies, preprints, in vitro or computational results without follow-up, and animal results used for a claim about humans |

Judge the design, not whether the full text was available; the table's own rating is only a first guess from keywords. Don't present a correlation as a cause, and say so when a claim goes against most of the evidence.
