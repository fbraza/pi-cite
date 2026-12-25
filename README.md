# @fbraza/pi-cite

Literature research for Pi: PubMed and Zotero search, open-access full text from Europe PMC, and structured reports, with a skill that guides the agent from question to cited review.

## Packages

One repository, one npm package for each program that installs it:

| Package | Installed by |
| --- | --- |
| `@fbraza/pi-cite` | Pi (`pi install npm:@fbraza/pi-cite`) |
| `@fbraza/pi-cite-mcp` | the MCP server people add in Pi Roam (`npm install -g @fbraza/pi-cite-mcp`) |
| `@fbraza/pi-cite-roam` | Pi Roam (`pi-roam plugin install npm:@fbraza/pi-cite-roam`): the Literature pane, see its [README](plugin/README.md) |

## Install

Requires Node.js **22.19.0 or later**.

**Pi** (1.0.1 or later within v1):

```bash
pi install npm:@fbraza/pi-cite
```

**Pi Roam**: install the MCP server, which has the same tools and skill.

```bash
npm install -g @fbraza/pi-cite-mcp
```

Then add it in Settings: **+ New → MCP server → Program on This device**, name `cite`, command `pi-cite-mcp`. See its [README](mcp/README.md).

Both read two optional environment variables: `NCBI_API_KEY` for faster PubMed access, and `ZOTERO_API_KEY` to search your Zotero library and flag papers you own. Zotero access is read-only.

## Features

- **`literature_search`**: PubMed search that flags papers already in your Zotero library.
- **`pubmed_search`**: PubMed only.
- **`zotero_search`**: your Zotero library, by title, creator, year or full text.
- **`europe_pmc_fulltext`**: sections of an open-access article, by DOI, PMID or PMCID.
- **`literature_report`**: a report, a per-paper table, and the experiments extracted from each paper, saved in `literature_review/<review_name>/` with a `review.json`.
- **`literature_reviews`** and **`literature_review_record`**: list the saved reviews, and record whether each is online as a Radius artifact (Pi Roam with Radius). Without Radius, reviews stay local.
- **Literature skill**: focused queries, verified citations and evidence-based synthesis. Full text only when you ask for it.

## Example

> Find recent studies of NLRP3 inhibition in Alzheimer’s disease. Which papers are already in my Zotero library? Retrieve the full text of the most relevant open-access ones.

## Codemode (optional)

Tools work directly by default. With Pi's codemode active, scripts call them instead and get structured results:

```js
const result = await tools.literature_search({ pubmed_query: 'NLRP3[tiab] AND "Alzheimer Disease"[mh]' });
text(result.papers.map(({ pmid, title }) => ({ pmid, title })));
```

To turn codemode on, add `"defaultTools": ["+codemode"]` to your Pi settings.

## Development

`src/core/` holds the tools, `src/pi/` the Pi extension and `mcp/` the MCP server.

```bash
npm ci
npm test
npm run typecheck
npm run build:mcp
```

To release, set the same version in `package.json` and `mcp/package.json`, update the changelog, and push a tag such as `v3.0.0`. GitHub Actions (`.github/workflows/publish.yml`) publishes both packages. The Pi Roam plugin is released on its own, by `plugin-v0.1.0`-style tags through the same workflow (see its [README](plugin/README.md)).

See [CHANGELOG.md](CHANGELOG.md) for changes and migration notes.
