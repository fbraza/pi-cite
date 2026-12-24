// The Literature pane: the reviews saved in the folder the conversation works in (literature_review/<name>/review.json),
// each with where its report is online, and the papers of a review's search_results.json. It reads the machine's files
// as the Files pane does; nothing is kept here.

import { Text } from "@earendil-works/elanor-react";
import type { Context, SessionId } from "@earendil-works/pi-roam/v1";
import { Files } from "@earendil-works/pi-roam/v1/files";
import type { Location } from "@earendil-works/pi-roam/v1/harness";
import { ErrorLine, NotAvailable, useHeld, useMessages } from "@earendil-works/pi-roam/v1/web";
import { useConversationLocation } from "@earendil-works/pi-roam/v1/web/sessions";
import type { SidePartProps } from "@earendil-works/pi-roam/v1/web/transcript";
import { useState } from "react";
import { useLoaded } from "./load.ts";
import { messages } from "./messages.ts";
import styles from "./pane.module.css";
import { type ReviewFiles, readPapers, readReviews } from "./review-files.ts";
import { PaperCard, ReviewRow } from "./review-views.tsx";
import { type Paper, type Review, reviewStatus } from "./reviews.ts";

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

function PlaceReviews({ session, location }: { readonly session: SessionId; readonly location: Location }) {
	const { t } = useMessages(messages);
	const hold = useHeld(Files, { workspace: session, machine: location.machine }, NO_READ);
	switch (hold.kind) {
		case "loading":
			return <Text>{t("loading")}</Text>;
		case "unavailable":
			return <NotAvailable />;
		case "failed":
			return <ErrorLine text={hold.error} />;
		case "ready":
			return <Reviews files={hold.held.plain} folder={location.folder} machine={location.machine} />;
	}
}

function Reviews({
	files,
	folder,
	machine,
}: {
	readonly files: ReviewFiles;
	readonly folder: string;
	readonly machine: Location["machine"];
}) {
	const { t } = useMessages(messages);
	const [open, setOpen] = useState<string>();
	const loaded = useLoaded(folder, (ctx: Context) => readReviews(files, folder, ctx));
	if (loaded.kind === "loading") return <Text>{t("loading")}</Text>;
	if (loaded.kind === "failed") return <ErrorLine text={t("failed", loaded.error)} />;
	const now = new Date();
	const reviews = loaded.value;
	const current = reviews.find((entry) => entry.review.name === open);
	if (current !== undefined) {
		return (
			<div className={styles.list}>
				<button className={styles.back} onClick={() => setOpen(undefined)} type="button">
					← {t("back")}
				</button>
				<ReviewPapers files={files} folder={current.folder} review={current.review} />
			</div>
		);
	}
	if (reviews.length === 0) return <Text>{t("noReviews")}</Text>;
	return (
		<div className={styles.list}>
			{reviews.map(({ folder: reviewFolder, review }) => (
				<ReviewRow
					folder={reviewFolder}
					key={review.name}
					machine={machine}
					onOpen={() => setOpen(review.name)}
					review={review}
					status={reviewStatus(review, now)}
				/>
			))}
		</div>
	);
}

function ReviewPapers({
	files,
	folder,
	review,
}: {
	readonly files: ReviewFiles;
	readonly folder: string;
	readonly review: Review;
}) {
	const { t } = useMessages(messages);
	const loaded = useLoaded(folder, (ctx: Context) => readPapers(files, folder, ctx));
	if (loaded.kind === "loading") return <Text>{t("loading")}</Text>;
	if (loaded.kind === "failed") return <ErrorLine text={t("failed", loaded.error)} />;
	const papers: readonly Paper[] | undefined = loaded.value;
	return (
		<div className={styles.list}>
			<h3 className={styles.heading}>{review.topic}</h3>
			{papers === undefined ? (
				<Text>{t("noPapers")}</Text>
			) : (
				papers.map((paper, index) => <PaperCard key={paper.pmid ?? index} paper={paper} />)
			)}
		</div>
	);
}
