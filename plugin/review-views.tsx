// What the Literature pane draws: a review as a row, a paper as a card.

import { Button, Stack, Text } from "@earendil-works/elanor-react";
import { useMessages } from "@earendil-works/pi-roam/v1/web";
import type { CSSProperties } from "react";
import { messages } from "./messages.ts";
import type { Paper, Review, ReviewStatus } from "./reviews.ts";

const BADGE: CSSProperties = { borderRadius: 999, padding: "1px 8px", fontSize: "0.8em", whiteSpace: "nowrap" };
const GREEN: CSSProperties = { ...BADGE, background: "#dff3e4", color: "#17753a" };
const AMBER: CSSProperties = { ...BADGE, background: "#fdefd0", color: "#8a5a00" };
const GRAY: CSSProperties = { ...BADGE, background: "#e8eaee", color: "#444" };
const RED: CSSProperties = { ...BADGE, background: "#fbe0e0", color: "#9b1c1c" };
const BLUE: CSSProperties = { ...BADGE, background: "#dcecfb", color: "#1b4f8a" };
const BADGES: CSSProperties = { display: "flex", flexWrap: "wrap", gap: 6 };
const CARD: CSSProperties = { border: "1px solid #dfe2e7", borderRadius: 10, padding: "8px 12px" };

/** A review: its topic, its size and where its report is online; pressing it opens its papers. */
export function ReviewRow({
	review,
	status,
	onOpen,
}: {
	readonly review: Review;
	readonly status: ReviewStatus;
	readonly onOpen: () => void;
}) {
	const { t } = useMessages(messages);
	const label =
		status === "online"
			? t("statusOnline", review.artifact.version)
			: status === "failed"
				? t("statusFailed")
				: status === "expired"
					? t("statusExpired")
					: t("statusPending");
	const style = status === "online" ? GREEN : status === "failed" ? RED : status === "expired" ? AMBER : GRAY;
	return (
		<div data-review={review.name} style={CARD}>
			<Stack gap="small">
				<Button hierarchy="secondary" onClick={onOpen}>
					{review.topic}
				</Button>
				<div style={BADGES}>
					<span style={style}>{label}</span>
					<span style={GRAY}>{t("papers", review.paperCount)}</span>
				</div>
				{review.artifact.url === undefined ? null : (
					<a href={review.artifact.url} rel="noreferrer" target="_blank">
						{t("openArtifact")}
					</a>
				)}
			</Stack>
		</div>
	);
}

/** A paper: title, authors, journal and year, and what is known of it. */
export function PaperCard({ paper }: { readonly paper: Paper }) {
	const { t } = useMessages(messages);
	const authors =
		paper.authors.length === 0
			? t("unknownAuthors")
			: paper.authors.slice(0, 3).join(", ") + (paper.authors.length > 3 ? " et al." : "");
	const where = [paper.journal, paper.year].filter((part) => part !== undefined).join(" · ");
	return (
		<div data-paper={paper.pmid} style={CARD}>
			<Stack gap="small">
				<Text>{paper.title}</Text>
				<Text>{authors}</Text>
				<Text>
					{[where, paper.pmid === undefined ? undefined : `PMID ${paper.pmid}`]
						.filter((part) => part !== undefined && part !== "")
						.join(" · ")}
				</Text>
				<div style={BADGES}>
					{paper.inZotero === true ? <span style={GREEN}>{t("inZotero")}</span> : null}
					{paper.inPmc ? <span style={BLUE}>{t("inPmc")}</span> : null}
					{paper.types.slice(0, 2).map((type) => (
						<span key={type} style={GRAY}>
							{type}
						</span>
					))}
				</div>
			</Stack>
		</div>
	);
}
