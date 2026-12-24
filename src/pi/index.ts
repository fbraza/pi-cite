import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { manageLiteratureTool, registerAutomaticExposure } from "./exposure.ts";
import {
  createEuropePmcFulltextTool,
  createLiteratureReportTool,
  createLiteratureReviewRecordTool,
  createLiteratureReviewsTool,
  createLiteratureSearchTool,
  createPubmedSearchTool,
  createZoteroSearchTool,
} from "./tools.ts";

export default function literatureToolsExtension(pi: ExtensionAPI) {
  const tools = [
    manageLiteratureTool(pi, createLiteratureSearchTool()),
    manageLiteratureTool(pi, createPubmedSearchTool()),
    manageLiteratureTool(pi, createZoteroSearchTool()),
    manageLiteratureTool(pi, createEuropePmcFulltextTool()),
    manageLiteratureTool(pi, createLiteratureReportTool()),
    manageLiteratureTool(pi, createLiteratureReviewsTool()),
    manageLiteratureTool(pi, createLiteratureReviewRecordTool()),
  ];
  registerAutomaticExposure(pi, tools);
}
