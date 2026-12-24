// The pane's views on page stand-ins (`/v1/testing/page`): a paper card's tags and its PubMed link, and a review row's
// Artifact button: a link to Radius when the report is online, else it opens the local report in the File pane.
import assert from "node:assert/strict";
import { afterEach, beforeEach, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import type { MachineId } from "@earendil-works/pi-roam/v1/environments";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { type PageStandIns, pageStandIns } from "@earendil-works/pi-roam/v1/testing/page";
import { FilePane } from "@earendil-works/pi-roam/v1/web/files";
import { type SessionSide, SessionSideProvider } from "@earendil-works/pi-roam/v1/web/transcript";
import type { ReactNode } from "react";
import { PaperCard, ReviewRow } from "../review-views.tsx";
import type { Paper, Review } from "../reviews.ts";
import literatureWeb from "../web.tsx";

const pi = ids.workspace("pi");
const MACHINE = "machine-1" as MachineId;

let page: PageStandIns;
beforeEach(async () => {
	page = await pageStandIns(
		{
			tree: { workspace: pi, kind: ids.kind("pi.things.pi"), name: "Root" },
			builtIns: ["things", "transcript", "mentions", "preferences"],
			facets: [{ name: "fbraza.pi-cite", facet: literatureWeb }],
			address: `/w/${pi}`,
		},
		context,
	);
});
afterEach(() => page.close(context));

const paper: Paper = {
	pmid: "23254930",
	title: "NLRP3 is activated in Alzheimer's disease",
	authors: ["Heneka MT", "Kummer MP", "Stutz A", "Delekate A"],
	journal: "Nature",
	year: 2013,
	inPmc: true,
	types: ["Journal Article"],
};

it("links the PMID to PubMed and tags a paper that is in Zotero", async () => {
	page.render(<PaperCard paper={{ ...paper, inZotero: true }} />);
	const link = await page.screen.findByRole("link", { name: "PMID 23254930" });
	assert.equal(link.getAttribute("href"), "https://pubmed.ncbi.nlm.nih.gov/23254930/");
	await page.screen.findByText("✓ Zotero");
	await page.screen.findByText("In PMC");
	await page.screen.findByText(/Heneka MT, Kummer MP, Stutz A et al\./);
});

it("tags a paper that is not in Zotero", async () => {
	page.render(<PaperCard paper={{ ...paper, inZotero: false }} />);
	await page.screen.findByText("✗ Zotero");
});

it("shows no Zotero tag when Zotero was not checked", async () => {
	page.render(<PaperCard paper={paper} />);
	await page.screen.findByText("In PMC");
	assert.equal(page.screen.queryByText(/Zotero/), null);
});

const review = (artifact: Review["artifact"]): Review => ({
	name: "nlrp3_inhibition_alzheimers_mouse_models",
	topic: "NLRP3 in Alzheimer's disease",
	paperCount: 8,
	updatedAt: "2026-01-01T00:00:00Z",
	queries: [],
	artifact,
});

function inSide(node: ReactNode, side: SessionSide) {
	return <SessionSideProvider value={side}>{node}</SessionSideProvider>;
}

it("opens an online report on Radius", async () => {
	const opened: unknown[] = [];
	const side: SessionSide = { area: "a", open: (...args: unknown[]) => void opened.push(args) } as SessionSide;
	const online = review({ status: "online", url: "https://radius.example/artifact/a1", version: 2 });
	page.render(
		inSide(
			<ReviewRow
				folder="/p/literature_review/x"
				machine={MACHINE}
				onOpen={() => {}}
				review={online}
				status="online"
			/>,
			side,
		),
	);
	const link = await page.screen.findByRole("link", { name: /Artifact/ });
	assert.equal(link.getAttribute("href"), "https://radius.example/artifact/a1");
	assert.deepEqual(opened, []);
});

it("opens the local report in the File pane when the report is not online", async () => {
	const opened: unknown[][] = [];
	const side: SessionSide = { area: "a", open: (...args: unknown[]) => void opened.push(args) } as SessionSide;
	page.render(
		inSide(
			<ReviewRow
				folder="/p/literature_review/x"
				machine={MACHINE}
				onOpen={() => {}}
				review={review({ status: "pending" })}
				status="pending"
			/>,
			side,
		),
	);
	await page.user.click(await page.screen.findByRole("button", { name: "Artifact" }));
	assert.deepEqual(opened, [
		[FilePane, { machine: MACHINE, path: "/p/literature_review/x/outputs/literature_report.md" }],
	]);
});

it("marks a failed upload and presses through to the papers", async () => {
	let pressed = 0;
	page.render(
		<ReviewRow
			folder="/p/literature_review/x"
			machine={MACHINE}
			onOpen={() => pressed++}
			review={review({ status: "failed", error: "HTTP 503" })}
			status="failed"
		/>,
	);
	await page.screen.findByText("Upload failed");
	await page.user.click(await page.screen.findByText("NLRP3 in Alzheimer's disease"));
	assert.equal(pressed, 1);
	assert.equal(page.screen.queryByRole("button", { name: "Artifact" }), null, "no area to open the report in");
});
