# Calling the tools in Pi

With codemode active, call the tools from a script as `tools.<name>(…)`. Otherwise call them directly.

## In a script

A call returns the data itself (`result.papers`, `result.sections`) and throws when it fails. Print only what the task needs, and save the rest with `write`.

```js
// @options: {"max_output_tokens": 6000, "timeout_ms": 180000}
const reviewName = "nlrp3_inhibition_alzheimers_mouse_models";
const outputsDir = `literature_review/${reviewName}/outputs`;
const topic = '(NLRP3[tiab] OR "NLR Family, Pyrin Domain-Containing 3 Protein"[mh]) AND ("Alzheimer Disease"[mh] OR alzheimer*[tiab])';
const queries = [
  topic,
  `${topic} AND (inhibitor*[tiab] OR knockout*[tiab] OR deficien*[tiab])`,
  `${topic} AND (patients[tiab] OR cohort*[tiab])`
];
const searches = [];
const failures = [];
for (let start = 0; start < queries.length; start += 2) {
  const batch = queries.slice(start, start + 2);
  const outcomes = await Promise.allSettled(batch.map(pubmed_query => tools.literature_search({ pubmed_query, max_results: 50 })));
  outcomes.forEach((outcome, index) => {
    if (outcome.status === "fulfilled") searches.push(outcome.value);
    else failures.push({ query: batch[index], error: String(outcome.reason) });
  });
}
// Every paper comes from PubMed, so its PMID identifies it across searches.
const papers = [...new Map(searches.flatMap(search => search.papers).map(paper => [paper.pmid, paper])).values()];
const savedPath = `${outputsDir}/search_results.json`;
await tools.write({ path: savedPath, content: JSON.stringify({ searches: searches.map(({ count, providers }) => ({ count, providers })), failures, papers }, null, 2) });
text({ searches: searches.map(({ count, providers }) => ({ count, providers })), failures, merged: papers.length, savedPath });
text(papers.map(({ pmid, title, year, publication_types, in_zotero }) => ({ pmid, title, year, publication_types, in_zotero })));
```

If every search failed, report that no evidence was retrieved.

To read complete abstracts, or to get the screened papers in citation order for the report, fetch them by PMID:

```js
const pmids = ["23254930", "40938771"];
const { papers } = await tools.literature_search({ pubmed_query: pmids.map(pmid => `${pmid}[uid]`).join(" OR "), max_results: pmids.length });
const ordered = pmids.map(pmid => papers.find(paper => paper.pmid === pmid)).filter(Boolean);
text(ordered.map(({ pmid, title, abstract }) => ({ pmid, title, abstract })));
// Then: await tools.literature_report({ review_name: reviewName, papers: ordered, topic: "NLRP3 in Alzheimer's disease", queries, synthesis_markdown })
```

Full text, two papers at a time. `status: "unavailable"` is a normal answer, not an error:

```js
// @options: {"timeout_ms": 180000}
const outcomes = await Promise.allSettled(["PMC8823704", "PMC8688424"].map(identifier =>
  tools.europe_pmc_fulltext({ identifier, sections: ["methods", "results"] })
));
text(outcomes.map(outcome => outcome.status === "fulfilled" ? outcome.value : { error: String(outcome.reason) }));
```

## Called directly

Results over 32 KB come back as a preview with `model_output.truncated`. The excerpts in it are not enough to cite from: read the complete JSON at `model_output.full_result_path`. That file is temporary, so copy it into the review folder if you need it later.

## Speed

The first `literature_search` reads the whole Zotero library, which can take a minute; later ones reuse it. Use `pubmed_search` when ownership doesn't matter. Requests are spaced to respect each provider's limits, and failed ones are not repeated: wait before trying again after a rate limit.
