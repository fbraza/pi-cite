// The Literature pane: the reviews saved in or below the folder the conversation works in, each with where it lives and
// where its report is online, and a review's papers as cards, a page at a time. The server (`Library`) walks the
// machine and reads the files; the page asks it for rows and pages only, and keeps nothing.

import { Text } from "@earendil-works/elanor-react";
import type { Context, SessionId } from "@earendil-works/pi-roam/v1";
import type { Location } from "@earendil-works/pi-roam/v1/harness";
import { ErrorLine, NotAvailable, useHeld, useMessages } from "@earendil-works/pi-roam/v1/web";
import { useConversationLocation } from "@earendil-works/pi-roam/v1/web/sessions";
import type { SidePartProps } from "@earendil-works/pi-roam/v1/web/transcript";
import { useState } from "react";
import { Library, type PaperRow, type ReviewFound } from "./contract.ts";
import { type PageAnswer, useLoaded, usePaged } from "./load.ts";
import { messages } from "./messages.ts";
import styles from "./pane.module.css";
import { PaperList, ReviewRow } from "./review-views.tsx";
import { reviewStatus } from "./reviews.ts";

/** How many cards one page brings. */
export const PAGE = 25;

/** The pane of session `session`'s conversation `conversation`. */
export function LiteraturePane({ session, conversation }: SidePartProps<undefined>) {
	const { t } = useMessages(messages);
	const where = useConversationLocation(session, conversation);
	switch (where.kind) {
		case "loading":
			return <Text>{t("loading")}</Text>;
		case "unavailable":
			return <NotAvailable />;
		case "failed":
			return <ErrorLine text={where.error} />;
		case "ready":
			if (where.chosen === null) return <Text>{t("nowhere")}</Text>;
			// Keyed by the session and the place: nothing it shows leaks into another.
			return (
				<PlaceReviews
					key={`${session}\n${where.chosen.machine}\n${where.chosen.folder}`}
					location={where.chosen}
					session={session}
				/>
			);
	}
}

const NO_READ = [] as const;

/** What the pane asks the server: a folder's reviews, a page of a review's papers. */
export type LibraryCalls = {
	reviews(
		args: { folder: string; fresh?: boolean },
		ctx: Context,
	): Promise<{ reviews: ReviewFound[]; partial: boolean }>;
	papers(
		args: { review: string; offset: number; limit: number },
		ctx: Context,
	): Promise<{ kind: "papers" | "none" | "tooLarge"; total: number; papers: PaperRow[] }>;
};

function PlaceReviews({ session, location }: { readonly session: SessionId; readonly location: Location }) {
	const { t } = useMessages(messages);
	const hold = useHeld(Library, { workspace: session, machine: location.machine }, NO_READ);
	switch (hold.kind) {
		case "loading":
			return <Text>{t("loading")}</Text>;
		case "unavailable":
			return <NotAvailable />;
		case "failed":
			return <ErrorLine text={hold.error} />;
		case "ready":
			return <Reviews folder={location.folder} library={hold.held.plain} machine={location.machine} />;
	}
}

export function Reviews({
	library,
	folder,
	machine,
}: {
	readonly library: LibraryCalls;
	readonly folder: string;
	readonly machine: Location["machine"];
}) {
	const { t } = useMessages(messages);
	const [open, setOpen] = useState<string>();
	// A Refresh reads again past the server's short cache: a new key, the read once more.
	const [round, setRound] = useState(0);
	const loaded = useLoaded(`${folder}\n${round}`, (ctx: Context) =>
		library.reviews({ folder, fresh: round > 0 }, ctx),
	);
	if (loaded.kind === "loading") return <Text>{t("loading")}</Text>;
	if (loaded.kind === "failed") return <ErrorLine text={t("failed", loaded.error)} />;
	const now = new Date();
	const { reviews, partial } = loaded.value;
	const current = reviews.find((entry) => entry.folder === open);
	if (current !== undefined) {
		return (
			<div className={styles.list}>
				<button className={styles.back} onClick={() => setOpen(undefined)} type="button">
					← {t("back")}
				</button>
				<ReviewPapers folder={current.folder} library={library} topic={current.review.topic} />
			</div>
		);
	}
	return (
		<div className={styles.list}>
			<div className={styles.listHead}>
				<span>{reviews.length === 0 ? null : t("reviews", reviews.length)}</span>
				<button className={styles.more} onClick={() => setRound((at) => at + 1)} type="button">
					{t("refresh")}
				</button>
			</div>
			{reviews.length === 0 ? <Text>{t("noReviews")}</Text> : null}
			{reviews.map(({ folder: reviewFolder, review, where }) => (
				<ReviewRow
					folder={reviewFolder}
					key={reviewFolder}
					machine={machine}
					onOpen={() => setOpen(reviewFolder)}
					review={review}
					status={reviewStatus(review, now)}
					where={where}
				/>
			))}
			{partial ? <Text>{t("partial")}</Text> : null}
		</div>
	);
}

function ReviewPapers({
	library,
	folder,
	topic,
}: {
	readonly library: LibraryCalls;
	readonly folder: string;
	readonly topic: string;
}) {
	const { t } = useMessages(messages);
	const { paged, more } = usePaged(folder, async (offset, ctx): Promise<PageAnswer<PaperRow>> => {
		const page = await library.papers({ review: folder, offset, limit: PAGE }, ctx);
		if (page.kind === "none") return { kind: "empty", why: t("noPapers") };
		if (page.kind === "tooLarge") return { kind: "empty", why: t("tooLarge") };
		return { kind: "items", items: page.papers, total: page.total };
	});
	return (
		<div className={styles.list}>
			<h3 className={styles.heading}>{topic}</h3>
			{paged.kind === "loading" ? <Text>{t("loading")}</Text> : null}
			{paged.kind === "failed" ? <ErrorLine text={t("failed", paged.error)} /> : null}
			{paged.kind === "empty" ? <Text>{paged.why}</Text> : null}
			{paged.kind === "items" ? (
				<PaperList busy={paged.busy} error={paged.error} onMore={more} papers={paged.items} total={paged.total} />
			) : null}
		</div>
	);
}
