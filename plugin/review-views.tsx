// What the Literature pane draws: a review as a row, a paper as a card. Hairlines and tokens, as the other panes.

import type { Location } from "@earendil-works/pi-roam/v1/harness";
import { useMessages } from "@earendil-works/pi-roam/v1/web";
import { FilePane } from "@earendil-works/pi-roam/v1/web/files";
import { useSessionSide } from "@earendil-works/pi-roam/v1/web/transcript";
import { messages } from "./messages.ts";
import styles from "./pane.module.css";
import type { Paper, Review, ReviewStatus } from "./reviews.ts";

/**
 * A review: its topic and its size and date; pressing it opens its papers. Its Artifact button opens the report: on
 * Radius when it is online, else the local file (rendered Markdown, in the File pane). A failed or expired upload says so.
 */
export function ReviewRow({
	review,
	status,
	folder,
	machine,
	onOpen,
}: {
	readonly review: Review;
	readonly status: ReviewStatus;
	readonly folder: string;
	readonly machine: Location["machine"];
	readonly onOpen: () => void;
}) {
	const { t } = useMessages(messages);
	const side = useSessionSide();
	const updated = new Date(review.updatedAt);
	const url = status === "online" ? review.artifact.url : undefined;
	return (
		<div className={styles.review} data-review={review.name}>
			<button className={styles.reviewMain} onClick={onOpen} type="button">
				<span className={styles.topic}>{review.topic}</span>
				<span className={styles.meta}>
					<span>{t("papers", review.paperCount)}</span>
					{Number.isNaN(updated.getTime()) ? null : <span>{updated.toLocaleDateString()}</span>}
					{status === "failed" ? (
						<span className={`${styles.tag} ${styles.negative}`}>{t("statusFailed")}</span>
					) : null}
					{status === "expired" ? (
						<span className={`${styles.tag} ${styles.warning}`}>{t("statusExpired")}</span>
					) : null}
				</span>
			</button>
			{url !== undefined ? (
				<a className={styles.artifact} href={url} rel="noreferrer" target="_blank" title={t("artifactOnline")}>
					{t("artifact")} ↗
				</a>
			) : side === undefined ? null : (
				<button
					className={styles.artifact}
					onClick={() => side.open(FilePane, { machine, path: `${folder}/outputs/literature_report.md` })}
					title={t("artifactLocal")}
					type="button"
				>
					{t("artifact")}
				</button>
			)}
		</div>
	);
}

/** A paper: bold title, authors, italic journal, year and a PMID that opens it on PubMed, then its tags. */
export function PaperCard({ paper }: { readonly paper: Paper }) {
	const { t } = useMessages(messages);
	const authors =
		paper.authors.length === 0
			? t("unknownAuthors")
			: paper.authors.slice(0, 3).join(", ") + (paper.authors.length > 3 ? " et al." : "");
	return (
		<article className={styles.paper} data-paper={paper.pmid}>
			<div className={styles.title}>{paper.title}</div>
			<div className={styles.authors}>{authors}</div>
			<div className={styles.authors}>
				{paper.journal === undefined ? null : <span className={styles.journal}>{paper.journal}</span>}
				{paper.journal !== undefined && paper.year !== undefined ? " · " : null}
				{paper.year}
				{paper.pmid === undefined ? null : (
					<>
						{paper.journal !== undefined || paper.year !== undefined ? " · " : null}
						<a href={`https://pubmed.ncbi.nlm.nih.gov/${paper.pmid}/`} rel="noreferrer" target="_blank">
							PMID {paper.pmid}
						</a>
					</>
				)}
			</div>
			<div className={styles.tags}>
				{paper.inZotero === true ? (
					<span className={`${styles.tag} ${styles.positive}`}>✓ {t("zotero")}</span>
				) : null}
				{paper.inZotero === false ? (
					<span className={`${styles.tag} ${styles.negative}`}>✗ {t("zotero")}</span>
				) : null}
				{paper.inPmc ? <span className={`${styles.tag} ${styles.information}`}>{t("inPmc")}</span> : null}
				{paper.types.slice(0, 2).map((type) => (
					<span className={styles.tag} key={type}>
						{type}
					</span>
				))}
			</div>
		</article>
	);
}
