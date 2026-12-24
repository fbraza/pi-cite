// What the Literature pane draws: a review as a row, a paper as a card. Hairlines and tokens, as the other panes.

import { useMessages } from "@earendil-works/pi-roam/v1/web";
import { messages } from "./messages.ts";
import styles from "./pane.module.css";
import type { Paper, Review, ReviewStatus } from "./reviews.ts";

const STATUS_STYLE: Record<ReviewStatus, string> = {
	pending: styles.tag!,
	online: `${styles.tag} ${styles.positive}`,
	failed: `${styles.tag} ${styles.negative}`,
	expired: `${styles.tag} ${styles.warning}`,
};

/** A review: its topic, its size and date, and where its report is online; pressing it opens its papers. */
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
	const updated = new Date(review.updatedAt);
	return (
		<button className={styles.review} data-review={review.name} onClick={onOpen} type="button">
			<span className={styles.topic}>{review.topic}</span>
			<span className={styles.meta}>
				<span className={STATUS_STYLE[status]}>{label}</span>
				<span>{t("papers", review.paperCount)}</span>
				{Number.isNaN(updated.getTime()) ? null : <span>{updated.toLocaleDateString()}</span>}
			</span>
		</button>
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
					<span className={`${styles.tag} ${styles.positive}`}>✓ {t("inZotero")}</span>
				) : null}
				{paper.inZotero === false ? <span className={styles.tag}>{t("notInZotero")}</span> : null}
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
