# Calling the tools over MCP

In Pi Roam, call the tools from a code mode script. Their names start with `mcp__` and the server's name; the examples use a server named `cite`. A result is `{ content, structuredContent, isError? }`:

- The data is in `structuredContent`: `.papers` for searches, `.sections` or `status: "unavailable"` for full text.
- A failed call **does not throw**. It resolves with `isError: true` and the reason in `content[0].text`, so check it on every result.
- A call that takes longer than 30 seconds is stopped by Pi Roam and does throw. Try it once more, on its own.
- Return or print only what the task needs. Never return a whole result: `content` repeats the data.

Submit at most two searches at a time. If `providers.zotero.reason` says the library is still being read, the papers are complete but ownership is unknown: search again in a minute to get it.

## Search, save, and print a selection

Use the **absolute** path of the project folder as `baseDir`.

```js
// @options: {"max_output_tokens": 6000, "timeout_ms": 180000}
const baseDir = "/absolute/path/to/project";
const reviewName = "nlrp3_inhibition_alzheimers_mouse_models";
const outputsDir = `${baseDir}/literature_review/${reviewName}/outputs`;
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
  const results = await Promise.all(batch.map(pubmed_query =>
    tools.mcp__cite__literature_search({ pubmed_query, max_results: 50 })
  ));
  results.forEach((result, index) => {
    if (result.isError) failures.push({ query: batch[index], error: result.content[0].text });
    else searches.push(result.structuredContent);
  });
}
// Every paper comes from PubMed, so its PMID identifies it across searches.
const papers = [...new Map(searches.flatMap(search => search.papers).map(paper => [paper.pmid, paper])).values()];
const savedPath = `${outputsDir}/search_results.json`;
await tools.write({ path: savedPath, content: JSON.stringify({ searches: searches.map(({ count, providers }) => ({ count, providers })), failures, papers }, null, 2) });
text({ searches: searches.map(({ count, providers }) => ({ count, providers })), failures, merged: papers.length, savedPath });
text(papers.map(({ pmid, title, year, publication_types, in_zotero }) => ({ pmid, title, year, publication_types, in_zotero })));
```

The saved file is usually too large to read back whole. To screen complete abstracts, fetch a few papers at a time by PMID:

```js
const pmids = ["23254930", "40938771"];
const found = await tools.mcp__cite__literature_search({ pubmed_query: pmids.map(pmid => `${pmid}[uid]`).join(" OR "), max_results: pmids.length });
text(found.isError ? found.content[0].text : found.structuredContent.papers.map(({ pmid, title, abstract }) => ({ pmid, title, abstract })));
```

If every search failed, report that no evidence was retrieved.

## Full text, only when asked for

At most 10 papers, **one at a time**: Europe PMC can be slow, and calls sent together share the 30 seconds each one gets. `unavailable` is a normal answer: fall back to the abstract and log the reason.

```js
// @options: {"timeout_ms": 300000}
for (const identifier of ["PMC8823704", "PMC8688424"]) {
  try {
    const result = await tools.mcp__cite__europe_pmc_fulltext({ identifier, sections: ["methods", "results"] });
    text(result.isError ? { identifier, error: result.content[0].text } : result.structuredContent);
  } catch (error) {
    text({ identifier, error: String(error) });
  }
}
```

## Report

The report is written on the machine the server runs on, so `base_dir` must be an absolute path there; a session working on another machine doesn't see those files. Fetch the screened papers by PMID and pass them in citation order:

```js
const pmids = ["23254930", "40938771"];
const found = await tools.mcp__cite__literature_search({ pubmed_query: pmids.map(pmid => `${pmid}[uid]`).join(" OR "), max_results: pmids.length });
if (found.isError) throw new Error(found.content[0].text);
const papers = pmids.map(pmid => found.structuredContent.papers.find(paper => paper.pmid === pmid));
const report = await tools.mcp__cite__literature_report({
  review_name: "nlrp3_inhibition_alzheimers_mouse_models", base_dir: "/absolute/path/to/project", papers,
  topic: "NLRP3 in Alzheimer's disease", synthesis_markdown: "Your review, with citations [1, 2] that match the table's # column.", queries: ["(NLRP3[tiab] OR ...) AND (\"Alzheimer Disease\"[mh] OR alzheimer*[tiab])"]
});
text(report.isError ? report.content[0].text : report.structuredContent.review);
```

## Publish to Radius

Only with the Radius tools. Publish the finished `literature_report.md` (your synthesis already written into it) and record the outcome, in one script so the text stays out of your context. A review that has an artifact id gets a new version; a failure is recorded, not retried.

`read` returns at most 2000 lines or 50 KB a call and does not say when it cut a file, so the script reads on until there are no more lines. Publishing a cut-off report would record it as online.

```js
const baseDir = "/absolute/path/to/project";
const reviewName = "nlrp3_inhibition_alzheimers_mouse_models";
const listed = await tools.mcp__cite__literature_reviews({ base_dir: baseDir });
if (listed.isError) throw new Error(listed.content[0].text);
const entry = listed.structuredContent.reviews.find(({ review }) => review.name === reviewName);
if (!entry) throw new Error(`No review named ${reviewName} in ${baseDir}`);
const { folder, review } = entry;

const path = `${folder}/outputs/literature_report.md`;
const lines = [];
for (;;) {
  const part = await tools.read({ path, offset: lines.length + 1 }).catch(() => undefined);
  if (part === undefined) break; // past the last line
  lines.push(...part.split("\n"));
}
if (!lines.length) throw new Error(`Could not read ${path}`);
const content = lines.join("\n");

let record;
try {
  const create = () => tools.mcp__radius__artifacts_create({ title: review.topic, visibility: "private", content_type: "text/markdown", content });
  let published = review.artifact.id
    ? await tools.mcp__radius__artifacts_versions_publish({ slug: review.artifact.id, content_type: "text/markdown", content, note: "Updated review" })
    : await create();
  // An artifact that Radius no longer has starts again as a new one.
  if (published.isError && /not_found/.test(published.content[0].text)) published = await create();
  if (published.isError) throw new Error(published.content[0].text);
  const { id, url, latest_version, expires_at } = published.structuredContent.artifact;
  record = { status: "online", artifact_id: id, artifact_url: url, version: latest_version, expires_at };
} catch (error) {
  record = { status: "failed", error: String(error) };
}
const recorded = await tools.mcp__cite__literature_review_record({ review_name: reviewName, base_dir: baseDir, ...record });
text(recorded.isError ? recorded.content[0].text : recorded.structuredContent.review);
```
