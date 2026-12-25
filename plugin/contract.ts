// The plugin's contract: the literature library on a machine as a person reaches it from a session (or any place).
// The server does the reading: it finds the reviews below a folder in one walk on the machine and hands the page small
// rows, and it reads a review's papers once and hands them out a page at a time, so the page never downloads a whole
// search_results.json and never walks a folder itself.

import {
	arr,
	bool,
	int,
	method,
	obj,
	oneOf,
	opt,
	Server,
	type Static,
	str,
	WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { MachineId } from "@earendil-works/pi-roam/v1/environments";
import { piCitePlugin } from "./plugin.ts";

/** A full path on the machine. */
const Path = str({ max: 4096 });

/** Where a review's report is online, as its review.json says. */
export const ArtifactRow = obj({
	status: oneOf("pending", "online", "failed"),
	url: opt(str({ max: 2048 })),
	version: opt(int({ min: 1 })),
	expiresAt: opt(str({ max: 64 })),
	error: opt(str({ max: 2000 })),
});

/** A review as the list shows it. */
export const ReviewRow = obj({
	name: str({ max: 200 }),
	topic: str({ max: 2000 }),
	paperCount: int({ min: 0 }),
	updatedAt: str({ max: 64 }),
	queries: arr(str({ max: 4000 }), { max: 500 }),
	artifact: ArtifactRow,
});

/** A review found: its folder, the review, and where it lives below the folder asked about ("" there). */
export const ReviewFound = obj({ folder: Path, where: str({ max: 4096 }), review: ReviewRow });
export type ReviewFound = Static<typeof ReviewFound>;

/** A paper as its card shows it: the first authors only (a card names three, then "et al."). */
export const PaperRow = obj({
	pmid: opt(str({ max: 32 })),
	title: str({ max: 2000 }),
	authors: arr(str({ max: 300 }), { max: 4 }),
	journal: opt(str({ max: 500 })),
	year: opt(int()),
	inZotero: opt(bool()),
	inPmc: bool(),
	types: arr(str({ max: 200 }), { max: 2 }),
});
export type PaperRow = Static<typeof PaperRow>;

/** The most papers one `papers` call answers. */
export const PAPERS_MAX = 100;

/**
 * The literature reviews on machine `machine` as a person reaches it from `workspace`: with Use there anywhere, with
 * Read alone only in the place's folders (`pi.files`' rule), else refused.
 */
export const Library = piCitePlugin.remote("library", {
	version: 1,
	params: { workspace: WorkspaceId, machine: MachineId },
	hostAddress: () => Server(),
	// The caller's access to the machine at the place: the reach each path is checked against.
	admission: obj({ access: oneOf("use", "read") }),
	state: {},
	methods: {
		/**
		 * The reviews in or below folder `folder`, newest first: every literature_review/<name>/review.json one walk on the
		 * machine finds (`folder` itself a literature_review folder or a review folder counts too), and whether a bound
		 * of the walk cut it (`partial`). Answered from a cache for a short while; `fresh` reads again.
		 */
		reviews: method(
			obj({ folder: Path, fresh: opt(bool()) }),
			obj({ reviews: arr(ReviewFound, { max: 2000 }), partial: bool() }),
		),
		/**
		 * Papers `offset` to `offset + limit` of the review in folder `review` (its outputs/search_results.json, else the
		 * papers of its analysis_object.json), and how many it has; `none` when it saved none, `tooLarge` past the
		 * server's bound for one file.
		 */
		papers: method(
			obj({ review: Path, offset: int({ min: 0 }), limit: int({ min: 1, max: PAPERS_MAX }) }),
			obj({
				kind: oneOf("papers", "none", "tooLarge"),
				total: int({ min: 0 }),
				papers: arr(PaperRow, { max: PAPERS_MAX }),
			}),
		),
	},
});
