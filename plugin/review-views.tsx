// What the Literature pane draws: a review as a row, a paper as a card. Hairlines and tokens, as the other panes.

import type { Location } from "@earendil-works/pi-roam/v1/harness";
import { useMessages } from "@earendil-works/pi-roam/v1/web";
import { FilePane } from "@earendil-works/pi-roam/v1/web/files";
import { useSessionSide } from "@earendil-works/pi-roam/v1/web/transcript";
import { useEffect, useEffectEvent, useRef } from "react";
import { messages } from "./messages.ts";
import styles from "./pane.module.css";
import type { Paper, Review, ReviewStatus } from "./reviews.ts";

/**
 * A review: its topic, its size and date, and where it lives below the conversation's folder (`where`, left out when it
 * is the folder's own literature_review); pressing it opens its papers. Its Artifact button opens the report: on
 * Radius when it is online, else the local file (rendered Markdown, in the File pane). A failed or expired upload says so.
 */
export function ReviewRow({
	review,
	status,
	folder,
	machine,
	onOpen,
	where = "",
}: {
	readonly review: Review;
	readonly status: ReviewStatus;
	readonly folder: string;
	readonly machine: Location["machine"];
	readonly onOpen: () => void;
	readonly where?: string;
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
					{where === "" ? null : (
						<span className={styles.where} title={folder}>
							{where}
						</span>
					)}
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

/**
 * A review's papers as cards: those read so far (`papers`, of `total`). The next page is asked for (`onMore`) as the
 * list's end scrolls into view, or at its button; `busy` while it is read, `error` when that read failed.
 */
export function PaperList({
	papers,
	total,
	busy,
	error,
	onMore,
}: {
	readonly papers: readonly Paper[];
	readonly total: number;
	readonly busy: boolean;
	readonly error?: string;
	readonly onMore: () => void;
}) {
	const { t } = useMessages(messages);
	const end = useRef<HTMLDivElement>(null);
	const more = papers.length < total;
	const ask = useEffectEvent(onMore);
	// Watched anew after each page: an end still in view after one joins brings the next (an observer only tells
	// changes), until the cards fill the pane. Not while a read failed: its button tries again.
	useEffect(() => {
		const marker = end.current;
		if (!more || busy || error !== undefined || marker === null || typeof IntersectionObserver === "undefined")
			return;
		const watch = new IntersectionObserver(
			(seen) => (seen.some((entry) => entry.isIntersecting) ? ask() : undefined),
			{
				rootMargin: "300px 0px",
			},
		);
		watch.observe(marker);
		return () => watch.disconnect();
	}, [more, busy, error]);
	return (
		<>
			{papers.map((paper, index) => (
				<PaperCard key={`${paper.pmid ?? ""}#${index}`} paper={paper} />
			))}
			<div className={styles.listEnd} ref={end}>
				<span>{t("shown", papers.length, total)}</span>
				{more ? (
					<button className={styles.more} disabled={busy} onClick={onMore} type="button">
						{busy ? t("loading") : error === undefined ? t("more") : t("retry")}
					</button>
				) : null}
			</div>
			{error === undefined ? null : <span className={styles.errorLine}>{error}</span>}
		</>
	);
}
