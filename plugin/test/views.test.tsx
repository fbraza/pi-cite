// The pane's views in a page of a real browser (`componentPage`): a paper card's tags and its PubMed link, a review
// row's Artifact button (a link to Radius when the report is online, else it opens the local report in the File pane)
// and the paper list's paging. Needs Chrome or Chromium (`CHROMIUM_BIN` names one it doesn't find by itself).
import assert from "node:assert/strict";
import { it } from "node:test";
import type { MachineId } from "@earendil-works/pi-roam/v1/environments";
import { componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { FilePane } from "@earendil-works/pi-roam/v1/web/files";
import { type SessionSide, SessionSideProvider } from "@earendil-works/pi-roam/v1/web/transcript";
import type { ReactNode } from "react";
import { PaperCard, PaperList, ReviewRow } from "../review-views.tsx";
import type { Paper, Review } from "../reviews.ts";

const MACHINE = "machine-1" as MachineId;

/** A page of a real browser on a real Pi, with this plugin's page code loaded. */
const open = () => componentPage({ as: "participant" });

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
	const page = await open();
	page.render(<PaperCard paper={{ ...paper, inZotero: true }} />);
	const link = await page.screen.findByRole("link", { name: "PMID 23254930" });
	assert.equal(link.getAttribute("href"), "https://pubmed.ncbi.nlm.nih.gov/23254930/");
	await page.screen.findByText("✓ Zotero");
	await page.screen.findByText("In PMC");
	await page.screen.findByText(/Heneka MT, Kummer MP, Stutz A et al\./);
});

it("tags a paper that is not in Zotero", async () => {
	const page = await open();
	page.render(<PaperCard paper={{ ...paper, inZotero: false }} />);
	await page.screen.findByText("✗ Zotero");
});

it("shows no Zotero tag when Zotero was not checked", async () => {
	const page = await open();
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
	const page = await open();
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
	const page = await open();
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
	const page = await open();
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

it("says where a review lives below the conversation's folder", async () => {
	const page = await open();
	page.render(
		<ReviewRow
			folder="/p/results/literature_review/x"
			machine={MACHINE}
			onOpen={() => {}}
			review={review({ status: "pending" })}
			status="pending"
			where="results"
		/>,
	);
	const where = await page.screen.findByText("results");
	assert.equal(where.getAttribute("title"), "/p/results/literature_review/x");
});

it("shows the papers read so far, asks for the next page at its button, and offers a retry after a failure", async () => {
	const page = await open();
	const many: Paper[] = Array.from({ length: 25 }, (_, at) => ({
		...paper,
		pmid: String(at + 1),
		title: `Paper ${at + 1}`,
	}));
	let asked = 0;
	page.render(<PaperList busy={false} onMore={() => asked++} papers={many} total={60} />);
	await page.screen.findByText("25 of 60 papers");
	// A real browser also asks by itself when the end of the list comes into view: the press asks at least once more.
	const before = asked;
	await page.user.click(await page.screen.findByRole("button", { name: "Show more" }));
	assert.ok(asked > before, "the button asks for the next page");
	page.render(<PaperList busy={true} onMore={() => asked++} papers={many} total={60} />);
	assert.equal((await page.screen.findByRole("button", { name: "Loading…" })).hasAttribute("disabled"), true);
	page.render(<PaperList busy={false} error="HTTP 503" onMore={() => asked++} papers={many} total={60} />);
	await page.screen.findByText("HTTP 503");
	const beforeRetry = asked;
	await page.user.click(await page.screen.findByRole("button", { name: "Try again" }));
	assert.ok(asked > beforeRetry, "the retry asks again");
	page.render(<PaperList busy={false} onMore={() => asked++} papers={many} total={25} />);
	await page.screen.findByText("25 of 25 papers");
	assert.equal(page.screen.queryByRole("button", { name: /Show|Try/ }), null);
});
