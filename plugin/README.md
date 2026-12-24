# Literature (pi-cite)

A Pi Roam plugin for [pi-cite](../README.md). It adds a Literature pane to a session: the reviews saved in the folder the conversation works in (`literature_review/<name>/review.json`), each with whether its report is online as a Radius artifact, and the papers of a review's `search_results.json` as cards (in Zotero, in PMC, study type).

It only reads files, through the machine's files as the Files pane does. It needs the cite MCP server (4.0.0 or later) to write them.

## Use

Open a session's "+" menu and choose Literature.

## Develop

```sh
npm install --ignore-scripts
npm run format
npm run check
npm test
```

From this folder, install it into a Pi with `pi-roam plugin install <this folder>`; **Apply** loads an edit.
