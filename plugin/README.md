# Literature (pi-cite)

A Literature pane for pi-cite: the literature reviews saved in or below a session's folder (every `literature_review/<name>/review.json` it finds) with whether their report is online as a Radius artifact, and the papers of a review as cards.

It only reads files. The plugin's server facet does the reading on the machine (one listing to find the reviews, a review's papers read once and paged to the page 25 at a time), as far as the person reaches (`pi.files`' rule: Use anywhere, Read in the place's folders). It needs the cite MCP server (4.0.0 or later) to write them.

## Install

```sh
pi-roam plugin install npm:@fbraza/pi-cite-roam
```

Or **Add plugin** on the Plugins page, with `npm:@fbraza/pi-cite-roam`.

## Use

Open a session's "+" menu and choose Literature.

## Develop

```sh
npm install --ignore-scripts
npm run format
npm run check
npm test
npm run test:page   # component tests in Chrome or Chromium; CHROMIUM_BIN names one it doesn't find by itself
```

From this folder, install it into a Pi with `pi-roam plugin install <this folder>`; **Apply** loads an edit.

To release, set the same version in `package.json` and `plugin.json`, add a `## [<version>]` heading to `CHANGELOG.md`, and push a tag such as `plugin-v0.1.1`. GitHub Actions publishes it.
