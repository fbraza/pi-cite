# @fbraza/pi-cite-mcp

An MCP server for literature research: PubMed and Zotero search, open-access full text from Europe PMC, and literature reports, with the skill that tells an agent how to use them. It has the same tools as the Pi extension [`@fbraza/pi-cite`](https://github.com/fbraza/pi-cite).

## Install in Pi Roam

Requires Node.js 22.19.0 or later.

```bash
npm install -g @fbraza/pi-cite-mcp
```

Then, in the Settings of Global (every session) or of one project: **+ New → MCP server → Program on This device**, with the name `cite` and the command `pi-cite-mcp`. Agents call the tools from code mode as `tools.mcp__cite__<tool>`.

Use the name `cite`: the skill's examples use it.

## API keys

The server reads them from the environment Pi Roam runs in:

| Variable | Use |
|---|---|
| `NCBI_API_KEY` | Higher PubMed rate limits (optional) |
| `ZOTERO_API_KEY` | Search your Zotero library and flag papers you own (optional, read-only) |
| `ZOTERO_LIBRARY=group`, `ZOTERO_GROUP_ID` | Use a group library instead of your own |

## Tools

| Tool | What it does |
|---|---|
| `literature_guide` | Returns the literature skill, or one of its reference files |
| `literature_search` | Searches PubMed and flags papers in your Zotero library |
| `pubmed_search` | Searches PubMed only |
| `zotero_search` | Searches your Zotero library |
| `europe_pmc_fulltext` | Returns sections of an open-access article |
| `literature_report` | Writes the report, summary table and analysis files to `literature_review/<review_name>/outputs/`, with a `review.json` |
| `literature_reviews` | Lists the saved reviews and whether each is online as a Radius artifact |
| `literature_review_record` | Records the result of publishing a review's report (online or failed) |

## Good to know

- **The first search** reads your whole Zotero library, which can take a while. If that takes more than 20 seconds, the search returns its papers without ownership, and the next one has it. After that the library is only read again when it changes.
- **Reports** are written on the machine the server runs on, and need an absolute `base_dir`: the project folder. A report goes to `literature_review/<review_name>/outputs/`, with a `review.json` that says whether it is online. The same `review_name` updates the same review.
- **Radius.** This server never calls Radius. When the agent has the Radius tools, the skill tells it to publish the report as a private artifact and record the result with `literature_review_record`. If that fails, or Radius isn't there, the review stays local; a `.INFO` file in its folder says it is not online, and `literature_reviews` with `unsynced: true` finds it later. Radius artifacts expire, so the local files are the record. A review whose artifact has expired is listed as `expired`; its `.INFO` appears the next time it is saved.
- **The skill** isn't listed under Pi Roam's Skills. The server tells agents to read `literature_guide` first.
