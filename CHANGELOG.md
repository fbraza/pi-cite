# Changelog

## Unreleased

### Added

- `literature_report` takes `synthesis_markdown`: the review itself, written by the agent for the user's question. It becomes the text of `literature_report.md`, and the generated counts and per-paper table follow it as an appendix. Before, the report was only those counts and the table, and the skill had the agent edit the file afterwards, which writing the report again erased. The skill now describes the structure of a good review (scope, bottom line, evidence grading, a section per theme, gaps, search log) and has the agent pass it in.

### Changed

- The generated lead of the report says "Literature summary" (it is counts and titles, not a synthesis).

## 4.0.0

### Breaking

- `literature_report` has no `mode` parameter and its output has no `mode` field. Its other changes are listed below.

### Added

- Reviews are saved as folders. `literature_report` takes a `review_name` (3 to 7 lowercase words joined by underscores) and a `base_dir` (default: the working directory), writes the report files to `literature_review/<review_name>/outputs/` and saves a `review.json` beside them: topic, queries, paper count, files, and whether the report is online as a Radius artifact. The same name updates the same review.
- `literature_reviews` lists the saved reviews with their status (`pending`, `online`, `failed` or `expired`); `unsynced: true` keeps those that are not online.
- `literature_review_record` stores the result of publishing a review's report: online with the artifact's id, URL and version, or failed with the error. A `.INFO` file in the review folder says the artifact is not online until it is.
- The literature skill publishes the finished report to Radius as a private artifact (a new version for a review that already has one) when the Radius tools are available, and records the result. The servers never call Radius themselves.

### Changed

- `literature_report` has no preclinical mode any more: every report has the experiment columns (experiment type, model system, assay or endpoint, finding), `experiment_extraction.csv`, and the experiment fields in `analysis_object.json` and the synthesis. They are extracted from each abstract unless curated `experiments` are passed. The `mode` parameter and the `mode` field of the output are gone. Papers without such details (a clinical study, for example) get an `unclassified` experiment type and empty cells.

### Deprecated

- `literature_report`'s `output_dir`: use `review_name`. It still works and writes no `review.json`.

## 3.0.0

### Added

- [`@fbraza/pi-cite-mcp`](mcp/README.md): the same tools and literature skill as an MCP server, for Pi Roam.
- A GitHub Actions workflow publishes both packages to npm when a version tag such as `v3.0.0` is pushed.

### Breaking

- `pubmed_search` and `zotero_search` no longer take `api_key`. It named the environment variable to read, so a call could send any variable's value, such as another service's key, to NCBI or Zotero. Keys now come only from `NCBI_API_KEY` and `ZOTERO_API_KEY`.

### Changed

- The report recognises PubMed preprints, and rates every preprint as preliminary whatever its study design.
- `literature_search` reads the Zotero library once and reuses it until Zotero reports a change, instead of reading all of it for every search.
- The literature skill is rewritten, a quarter of its former size, and no longer assumes Pi. `pubmed-queries.md` replaces four PubMed references: its templates are checked against PubMed, cover preclinical studies, and no longer miss papers that have no MeSH terms yet. `calling-the-tools.md` replaces `codemode-workflows.md`. The preclinical extraction guide is gone; the `preclinical` report mode stays.
- Split the source into `src/core/` (providers, schemas, report and tool definitions, with no Pi imports and no environment access) and `src/pi/` (the Pi extension: exposure, credentials, bounded output and rendering), so other hosts can use the same tools. The extension entry point moved to `src/pi/index.ts`; tool names, results and rendering are unchanged.

## 2.0.0

Prepared as a major release because codemode results change from text/JSON strings to structured objects, Pi v1/Node.js requirements change, and undocumented registration wrappers are removed. Large direct-output presentation also changes. Tool names and provider evidence contracts are retained.

### Changed

- Target Pi v1: require Pi 1.0.1 or later within v1 and Node.js 22.19.0 or later. Development uses Pi/Pi TUI 1.0.1 and TypeBox 1.3.27; host packages are not bundled.
- Replace the skill's Python scripts (`synthesis.py`, `generate_table.py`, `export_all.py`, `extract_experiments.py`) with a TypeScript `literature_report` tool. It writes `literature_report.md`, `paper_summary_table.csv`, `analysis_object.json` (formerly `analysis_object.pkl`) and, in preclinical mode, `experiment_extraction.csv` to `output_dir`, from inline `papers` or a saved `papers_path`. Preclinical mode extracts experiments itself unless curated `experiments` are passed. Output matches the scripts apart from the fixes below; Python is no longer needed. Its annotations differ from the search tools: it writes local files (not read-only) and never reaches the network (not open-world).
- Saved tool-exposure states from before `literature_report` existed keep their choices; the new tool starts as `auto`.
- All tools declare output schemas and return validated `structuredContent`. Codemode receives objects rather than JSON strings; complete structured data is retained independently of model-facing text.
- Route default literature tools through codemode when it is active, or activate them directly otherwise. Merely registering codemode does not enable this routing.
- Group tools in the `literature` namespace with read-only, non-destructive, idempotent, open-world annotations. Longer guidance is discoverable through `describeNamespace("literature")`.
- Preserve observed tool choices across reload/resume through branch-local `pi-cite-exposure` entries, outside model context. Reconcile at lifecycle boundaries without changing global codemode settings or unrelated selections.
- Add compact/expanded Europe PMC rendering for progress, excerpts, expected unavailability, provenance, licensing, missing sections, and truncation.
- Adapt search tables to terminal-column widths and Unicode. Expanded views preview five papers; full-text views preview five sections and 320 terminal columns of prose per section. These limits affect presentation only, not returned evidence.
- Document exposure precedence and replace positional reset/restoration flags with named options, without changing the algorithm.
- Limit successful final model-facing text to 32 KiB of UTF-8, including provider warnings and retrieval instructions. Small evidence keeps its original text shape; large evidence returns labeled JSON previews and a complete private JSON artifact.
- Include nonfatal provider warnings in model content, not only structured/UI details. Renderers show model-preview truncation separately from excerpt/UI truncation and expose the complete artifact path in expanded views.
- Serialize HTTP/body consumption per provider within the loaded runtime. Apply shared 350 ms/120 ms NCBI pacing (without/with an API key), longest Zotero Backoff/Retry-After, and NCBI/Europe PMC Retry-After. No automatic retries or cross-process quota enforcement are added.
- Add structured codemode skill examples for two-call batches, partial-success retention, multi-identifier deduplication, ownership preservation, saving complete results through write, evidence projection, and opt-in full-text retrieval. Codemode storage remains for small state only.
- Expand deterministic real Pi coverage for nested progress, operational/permission failures, result-hook replacements, cancellation, and all four SDK-bound runtime modes with codemode on/only. No live model/provider access is used.
- Add POSIX pseudo-terminal smoke tests using real Pi TUI/ProcessTerminal for regular/fullscreen rendering, keyboard expansion, artifact paths, resize, theme changes, failures, and terminal restoration. Validate an actual npm tarball through Pi's package/skill loader without bundling host dependencies.

### Fixed

- XML/HTML decoding removes markup before decoding entities, once: escaped text such as `ages &lt; 18 and scores &gt; 8` is no longer stripped as a tag, `&amp;lt;` stays `&lt;`, and numeric entities decode.
- PubMed authors are parsed one `<Author>` at a time, in order, so a name never takes parts of the next author; collective names keep their place in the list.
- An HTTP 200 ESearch reply carrying an error object (or no result list) now fails the search instead of returning zero papers.
- Empty PubMed searches report the effective query (with filters) and `total: 0`.
- Deduplication merges every group a bridging record matches (a PMID-only and a DOI-only record, then one carrying both), so one study is never listed twice.
- `in_zotero: false` only when the ownership scan covered the whole library. Beyond the scan cap, unmatched papers keep `in_zotero` absent, and the summary table shows `Unknown` (not `No`) for any unchecked paper.
- Error messages no longer leak credentials or response bodies: the NCBI `api_key` is redacted, and Zotero errors give only status and path. Zotero pagination never follows a `next` link (which would receive the API key) off `api.zotero.org`.
- Europe PMC excerpts and headings are never cut inside a surrogate pair.
- The request gate releases its lane when the owning call is cancelled, even if the operation never settles, so one stuck call cannot block later requests.
- Report: pipes in Markdown table cells are escaped so rows keep their columns; list-valued authors in `experiment_extraction.csv` are joined with `; ` instead of written as a Python list; papers without a PMID or DOI get their own extracted experiment; curated experiments produce `experiment_extraction.csv` and per-type counts like extracted ones.
- Failed tool calls honor Pi's renderer error context and no longer receive generated success checkmarks. Missing final display details no longer appear as empty successful searches.
- Expanded search views recover missing queries from call arguments. Successful PubMed searches retain warnings when Zotero ownership checks fail.
- Result components refresh correctly on invalidation and resize, and reuse only extension-owned components.
- `sleep()` removes abort listeners after completion/cancellation, clears cancelled timers, and rejects pre-aborted signals without scheduling a timer or attaching a listener. The existing `Error("Request aborted")` contract is unchanged.
- Cancellation during Zotero ownership checks now rejects the literature call instead of returning a successful unchecked search. Queued/backoff cancellations send no request, and release their own queue slot without allowing overlap with an active request.

### Removed

- The skill's Python scripts (`skills/literature/scripts/`), replaced by `literature_report`.
- Unused `registerPubmedSearchTool`, `registerZoteroSearchTool`, `registerLiteratureSearchTool`, and `registerEuropePmcFulltextTool` wrappers. No repository callers or documented standalone API were found. Tool factories and tool names remain unchanged.
- Consumers using undocumented deep imports of these wrappers must migrate to the Pi extension entry, `src/index.ts`. Because source files were shipped, external deep-import usage cannot be ruled out.

### Migration notes

#### Structured results

Use `result.papers` instead of `JSON.parse(result)` in codemode:

| Tool | Result |
|---|---|
| `pubmed_search` | `{ count, papers, query, total? }`; query includes applied filters |
| `zotero_search` | `{ count, papers, query, total? }` |
| `literature_search` | `{ count, papers, providers }` |
| `europe_pmc_fulltext` | `status: "full_text"` or `status: "unavailable"`, with provenance and excerpt/fallback data |

Search `count` is the number of returned papers; `total` is optional. Missing optional fields are omitted. Literature display events/previews remain in UI details, not structured output. A Zotero provider's count refers to scanned library items, not matched candidates.

Expected full-text unavailability is normal data with `recommended_fallback: "pubmed_abstract"`; it does not fetch an abstract automatically. Operational failures reject. Final structured outputs are schema-validated.

#### Automatic exposure

- Use `defaultTools: ["+codemode"]` for automatic routing. `--tools codemode` restricts the registry to codemode and does not make literature tools script-callable.
- Explicit startup/later activation remains authoritative, subject to Pi's global `codemode.mode: "only"` request projection. CLI/SDK registry allowlists and exclusions are respected.
- Already-active literature tools on the first upgrade/reload are conservatively preserved as explicit selections, because Pi does not expose selection provenance. Start a fresh session without explicitly naming literature tools for automatic defaults.
- Use a negative modifier such as `"-pubmed_search"` in `defaultTools`, or a registry exclusion, to disable an already-inactive codemode tool. Removing it from the active set alone cannot express a new disable.
- An unchanged positive override does not repeatedly undo a recorded manual disable. Removing an override does not erase recorded preferences; explicit later activation can re-enable the tool.
- Mid-session activation changes take effect before the next agent run. The extension does not enable codemode or change its global mode.

#### Bounded evidence and temporary artifacts

Small search results keep their paper-array text block; small Europe PMC results keep their result-object text. Literature provider warnings may add a second text block. Large direct text instead contains `model_output`, `result_metadata`, and `paper_previews` or `section_previews`. The preview is not the public output-schema shape: `abstract_excerpt`/`text_excerpt` are shortened prose, and long descriptive metadata/arrays may also be shortened. Citation IDs, source URLs, license strings, and warnings are kept verbatim up to 1024 serialized UTF-8 bytes per field; larger values are replaced with an explicit omission object, never a plausible-looking shortened ID/URL. Read omitted fields and complete evidence from the artifact before citing.

`model_output` includes original/full-result byte counts, total/shown paper or section counts, and `full_result_path`. The artifact contains exactly the complete structured result, not UI event histories; use read with offset/limit or bash to select complete records. Codemode receives the complete structured object without presentation metadata. Preserve `.papers`/`.sections` when passing saved evidence into existing workflows.

Oversized successful results create a unique `pi-cite-evidence-*` directory under the OS temporary directory, with a `result.json` file. POSIX permissions are 0700 for the directory and 0600 for the file. Creation occurs only after output-schema validation; failed/cancelled writes and preview-construction failures are cleaned up. A filesystem failure rejects rather than reporting an inaccessible artifact. Successful files remain after shutdown/reload so transcript links are usable, but may be removed by the OS or explicitly deleted. Copy needed evidence into the review folder for durable retention. Files may contain private Zotero data; this is a local scratch-file side effect, not a Zotero write.

Scheduling is shared by the loaded modules, not other processes or newly loaded module instances. Large ownership scans or long server backoff can exceed script deadlines. Queue/backoff waits are abortable and in-flight fetches receive the signal; await all script batches and do not retry rate-limited calls in a tight loop. Provider failures still reject; expected Europe PMC unavailability remains normal fallback data.

#### Rendering

UI preview omissions are labeled separately from truncation of the returned excerpts. Interactive transcripts and HTML exports use the same per-tool renderers; execution remains independent of terminal UI. Structured evidence and emitted progress payloads are unchanged by rendering updates. Phase 5 changes request scheduling and large model-content presentation as described above.
