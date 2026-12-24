// The plugin's texts people read: the Literature pane's.

import { piCitePlugin } from "./plugin.ts";

export const messages = piCitePlugin.messages({
	en: {
		title: "Literature",
		loading: "Loading…",
		nowhere: "This conversation works in no folder, so it has no reviews to show.",
		noReviews: "No saved reviews yet. Ask for a literature review, and it will show here.",
		failed: (error: string) => `Could not read the reviews: ${error}`,
		papers: (count: number) => (count === 1 ? "1 paper" : `${count} papers`),
		back: "All reviews",
		noPapers: "This review has no search_results.json to show.",
		statusPending: "Not online",
		statusOnline: (version: number | undefined) => (version === undefined ? "Online" : `Online · v${version}`),
		statusFailed: "Upload failed",
		statusExpired: "Expired",
		openArtifact: "Open on Radius",
		inZotero: "In Zotero",
		notInZotero: "Not in Zotero",
		inPmc: "In PMC",
		unknownAuthors: "Authors unknown",
	},
	de: {
		title: "Literatur",
		loading: "Lädt…",
		nowhere: "Diese Unterhaltung arbeitet in keinem Ordner, also gibt es keine Reviews.",
		noReviews: "Noch keine gespeicherten Reviews. Bitte um ein Literatur-Review, dann erscheint es hier.",
		failed: (error: string) => `Die Reviews konnten nicht gelesen werden: ${error}`,
		papers: (count: number) => (count === 1 ? "1 Paper" : `${count} Paper`),
		back: "Alle Reviews",
		noPapers: "Dieses Review hat keine search_results.json zum Anzeigen.",
		statusPending: "Nicht online",
		statusOnline: (version: number | undefined) => (version === undefined ? "Online" : `Online · v${version}`),
		statusFailed: "Upload fehlgeschlagen",
		statusExpired: "Abgelaufen",
		openArtifact: "Auf Radius öffnen",
		inZotero: "In Zotero",
		notInZotero: "Nicht in Zotero",
		inPmc: "In PMC",
		unknownAuthors: "Autoren unbekannt",
	},
});
