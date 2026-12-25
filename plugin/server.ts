// The plugin on the server: the literature library on a machine, read as far as its reader reaches (`pi.files`' rule:
// Use anywhere, Read alone only in the place's folders). The walking and the reading happen here, on the machine's own
// files, not in the page through many small requests.

import { type Admission, allow, constant, defineFacet, deny, invalid } from "@earendil-works/pi-roam/v1";
import { callerOfPrincipal, Things } from "@earendil-works/pi-roam/v1/server";
import { MachineConnections, reachMachine } from "@earendil-works/pi-roam/v1/server/environments";
import {
	foldersNow,
	inFolders,
	PlaceFoldersOf,
	placeAccess,
	reachablePath,
} from "@earendil-works/pi-roam/v1/server/files";
import { Library } from "./contract.ts";
import { findReviews, type MachineFiles, PaperCache, pageOf, ReviewsCache } from "./library.ts";

export default defineFacet((host) => {
	host.serve(
		Library,
		({ workspace, machine }, _principal, { access }, own) => {
			const things = own.get(Things, {});
			const keep = own.registry(MachineConnections);
			// For Read, the place's folders: read at each use, so a change of them takes effect at the next call.
			const place = access === "read" ? own.get(PlaceFoldersOf, { workspace, machine }) : undefined;
			const found = new ReviewsCache();
			const papers = new PaperCache();
			/** The machine now (a host is valid only until its connection drops), and the reach a path is checked by. */
			const reach = async (ctx: Parameters<typeof foldersNow>[1]) => {
				const at = await reachMachine(things, keep.value, workspace, machine, ctx);
				if (at === undefined) throw invalid("args", `pi-cite: machine ${machine} can't be reached`);
				const rule = place === undefined ? USE : ({ kind: "read", folders: await foldersNow(place, ctx) } as const);
				return { at, rule };
			};
			return {
				reviews: async ({ folder, fresh }, ctx) => {
					const { at, rule } = await reach(ctx);
					const real = await reachablePath(at, rule, workspace, folder, ctx);
					const answer = await found.reviews(`${real}`, fresh === true, () =>
						findReviews(at.env as unknown as MachineFiles, real, ctx),
					);
					// Read reaches no further than the place's folders, a review found through a link either.
					if (rule.kind === "use") return answer;
					return { ...answer, reviews: answer.reviews.filter((entry) => inFolders(rule.folders, entry.folder)) };
				},
				papers: async ({ review, offset, limit }, ctx) => {
					const { at, rule } = await reach(ctx);
					const real = await reachablePath(at, rule, workspace, review, ctx);
					return pageOf(await papers.cards(at.env as unknown as MachineFiles, real, ctx), offset, limit);
				},
			};
		},
		{
			// The caller's access to the machine at the place, from its ticks there alone.
			admit: (params, principal, own) => {
				const caller = callerOfPrincipal(principal);
				if (caller.kind !== "person") return constant(NOT_A_PERSON);
				return own.derive([placeAccess(params, caller, own)], ([access]) =>
					access.kind === "none"
						? deny(access.denial.text, access.denial.message)
						: allow({ access: access.kind }),
				);
			},
		},
	);
});

/** Use's reach: anywhere on the machine. */
const USE = { kind: "use" } as const;

/** The denial of anyone but a person: the library is read by people. */
const NOT_A_PERSON: Admission<never> = deny("pi-cite: the literature library is read by people");
