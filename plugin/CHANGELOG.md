## [1.2.1]

### Changed

- Built and tested against Pi Roam 1.12 (peer `^1.12.0`). The page tests run as component tests in a real Chromium (`componentPage`), from a copy of the plugin's files, to work around [earendil-works/pi#13690](https://github.com/earendil-works/pi/issues/13690).
- `package.json`'s description is the manifest's.

## [1.2.0]

### Changed

- The server does the reading: a new `fbraza.pi-cite.library` object (Use anywhere on the machine, Read only in the place's folders, as `pi.files`) finds a folder's reviews with one listing on the machine (`listFiles`, bounded in entries, bytes and time; a bounded walk, 8 folders at a time, where the machine can't list) and reads each review.json 8 at a time. The page used to walk the folder itself with up to ~400 Files requests, ~170 at once, at every opening. Found reviews are kept 30 s per folder, one walk at a time; Refresh reads again.
- A review's papers are read once on the server (search_results.json, else analysis_object.json's papers; up to 64 MiB), kept as slim cards per version of the file, and handed to the page 25 at a time: the page no longer downloads the whole file, so the 1 MiB text limit of Files no longer applies.
- The pane says when a folder was too large to search whole.

## [1.1.0]

### Changed

- The Literature pane finds reviews below the conversation's folder, not only in its own `literature_review/`: it walks the folder (up to 6 levels and 400 folders, skipping dotted folders and tool folders such as `node_modules`) for every `literature_review/<name>/review.json`, and shows the folder each review lives in under its topic. A conversation working in a `literature_review` folder or in a review folder itself shows those reviews.
- More than 20 reviews in one `literature_review` folder all show: a cut listing is listed again by first character.
- A review's papers show 25 at a time; the next 25 join as the end of the list scrolls into view, or at its "Show more" button, with a count such as "25 of 508 papers".
- A `search_results.json` over 1 MiB (more than Pi reads as text) now says so, instead of saying the review has none.

## [1.0.0]

### Changed

- The first stable release: the Literature pane as in 0.1.0, now with a stable version. Nothing else changed.

## [0.1.0]

### Added

- The Literature pane: the reviews saved in the conversation's folder (`literature_review/*/review.json`) with an Artifact button (the artifact on Radius when the report is online, else the local report), and a review's papers from `search_results.json` as cards with a PubMed link and Zotero and PMC tags.
