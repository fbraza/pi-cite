// The plugin's web facet: the Literature pane, a side entry of a session view, and its texts.

import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { DescriptionIcon } from "@earendil-works/pi-roam/v1/web";
import { SessionParts, sidePart } from "@earendil-works/pi-roam/v1/web/transcript";
import { LiteraturePane } from "./literature-pane.tsx";
import { messages } from "./messages.ts";
import { LiteraturePaneToken } from "./tokens.ts";

export default defineFacet((_host, self) => {
	self.contribute(SessionParts, [
		sidePart({
			token: LiteraturePaneToken,
			title: messages.message("title"),
			icon: DescriptionIcon,
			component: LiteraturePane,
		}),
	]);
	self.contribute(Translations, messages.translations);
});
