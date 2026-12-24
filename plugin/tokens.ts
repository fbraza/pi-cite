// The plugin's names on the page: its side entry's token.

import { plugin } from "@earendil-works/pi-roam/v1/web";

const web = plugin("fbraza.pi-cite");

/** The Literature pane, a side entry of `SessionParts`. */
export const LiteraturePaneToken = web.sidePart<undefined>("literature");
