// The plugin's texts people read: the Literature pane's.

import { piCitePlugin } from "./plugin.ts";

export const messages = piCitePlugin.messages({
	en: {
		title: "Literature",
		loading: "Loading…",
		nowhere: "This conversation works in no folder, so it has no reviews to show.",
		noReviews: "No saved reviews in or below this folder yet. Ask for a literature review, and it will show here.",
		failed: (error: string) => `Could not read the reviews: ${error}`,
		papers: (count: number) => (count === 1 ? "1 paper" : `${count} papers`),
		back: "All reviews",
		noPapers: "This review has no search_results.json to show.",
		tooLarge:
			"This review's papers file is over 64 MiB, more than the server reads at once, so its papers can't be shown here.",
		shown: (shown: number, total: number) => (total === 1 ? "1 paper" : `${shown} of ${total} papers`),
		more: "Show more",
		retry: "Try again",
		reviews: (count: number) => (count === 1 ? "1 review" : `${count} reviews`),
		refresh: "Refresh",
		partial:
			"The folder is large: the search stopped at its bounds, so some reviews deeper down may be missing. Open the session in a folder closer to them.",
		statusFailed: "Upload failed",
		statusExpired: "Expired",
		zotero: "Zotero",
		artifact: "Artifact",
		artifactOnline: "Open the report on Radius",
		artifactLocal: "Not on Radius: opens the local report",
		inPmc: "In PMC",
		unknownAuthors: "Authors unknown",
	},
	de: {
		title: "Literatur",
		loading: "Lädt…",
		nowhere: "Diese Unterhaltung arbeitet in keinem Ordner, also gibt es keine Reviews.",
		noReviews:
			"Noch keine gespeicherten Reviews in oder unter diesem Ordner. Bitte um ein Literatur-Review, dann erscheint es hier.",
		failed: (error: string) => `Die Reviews konnten nicht gelesen werden: ${error}`,
		papers: (count: number) => (count === 1 ? "1 Paper" : `${count} Paper`),
		back: "Alle Reviews",
		noPapers: "Dieses Review hat keine search_results.json zum Anzeigen.",
		tooLarge:
			"Die Paper-Datei dieses Reviews ist größer als 64 MiB, mehr als der Server auf einmal liest, daher können seine Paper hier nicht angezeigt werden.",
		shown: (shown: number, total: number) => (total === 1 ? "1 Paper" : `${shown} von ${total} Papern`),
		more: "Mehr anzeigen",
		retry: "Erneut versuchen",
		reviews: (count: number) => (count === 1 ? "1 Review" : `${count} Reviews`),
		refresh: "Aktualisieren",
		partial:
			"Der Ordner ist groß: Die Suche hielt an ihren Grenzen an, daher fehlen vielleicht tiefer liegende Reviews. Öffne die Sitzung in einem Ordner näher an ihnen.",
		statusFailed: "Upload fehlgeschlagen",
		statusExpired: "Abgelaufen",
		zotero: "Zotero",
		artifact: "Artifact",
		artifactOnline: "Den Bericht auf Radius öffnen",
		artifactLocal: "Nicht auf Radius: öffnet den lokalen Bericht",
		inPmc: "In PMC",
		unknownAuthors: "Autoren unbekannt",
	},
});
