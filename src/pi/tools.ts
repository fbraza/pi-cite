/** The shared literature tools as Pi tools: environment credentials, progress updates, bounded text and rendering. */
import { withFileMutationQueue } from "@earendil-works/pi-coding-agent";
import type { Static, TSchema } from "typebox";
import { credentialsFromEnv } from "../core/context.ts";
import {
  europePmcFulltextTool,
  literatureReportTool,
  literatureReviewRecordTool,
  literatureReviewsTool,
  literatureSearchTool,
  pubmedSearchTool,
  zoteroSearchTool,
  type LiteratureTool,
  type ToolContext,
} from "../core/tools.ts";
import { evidenceResult } from "./evidence-output.ts";
import { renderEuropePmcFulltextResult, renderLiteratureSearchResult, renderProviderSearchResult } from "./rendering.ts";
import { LITERATURE_NAMESPACE } from "./tool-metadata.ts";
import { emitProgress, structuredResult, type TextToolUpdate } from "./tool-output.ts";

/** What Pi registers of a shared definition; `run` stays behind `execute`. */
function definitionOf<TParams extends TSchema, TOutput extends TSchema, TDetails extends Record<string, unknown>>(
  { run: _run, ...definition }: LiteratureTool<TParams, TOutput, TDetails>,
) {
  return { namespace: LITERATURE_NAMESPACE, ...definition };
}

/** A provider search: credentials are read at each call, and large evidence is bounded for the model. */
function searchTool<TParams extends TSchema, TOutput extends TSchema, TDetails extends Record<string, unknown>>(
  tool: LiteratureTool<TParams, TOutput, TDetails>,
) {
  return {
    ...definitionOf(tool),
    async execute(_toolCallId: string, params: Static<TParams>, signal?: AbortSignal, onUpdate?: TextToolUpdate) {
      const { data, text, details } = await tool.run(params, {
        signal,
        credentials: credentialsFromEnv(process.env),
        onProgress: (message, progress) => emitProgress(onUpdate, message, progress),
      });
      return evidenceResult(tool.outputSchema, text, data, details, { signal });
    },
  };
}

type ProviderRender = typeof renderProviderSearchResult;

export function createLiteratureSearchTool() {
  return { ...searchTool(literatureSearchTool), renderResult: renderLiteratureSearchResult };
}

export function createPubmedSearchTool() {
  return {
    ...searchTool(pubmedSearchTool),
    renderResult: (
      result: Parameters<ProviderRender>[1],
      options: Parameters<ProviderRender>[2],
      theme?: Parameters<ProviderRender>[3],
      context?: Parameters<ProviderRender>[4],
    ) => renderProviderSearchResult("pubmed", result, options, theme, context),
  };
}

export function createZoteroSearchTool() {
  return {
    ...searchTool(zoteroSearchTool),
    renderResult: (
      result: Parameters<ProviderRender>[1],
      options: Parameters<ProviderRender>[2],
      theme?: Parameters<ProviderRender>[3],
      context?: Parameters<ProviderRender>[4],
    ) => renderProviderSearchResult("zotero", result, options, theme, context),
  };
}

export function createEuropePmcFulltextTool() {
  return { ...searchTool(europePmcFulltextTool), renderResult: renderEuropePmcFulltextResult };
}

/** Report files share Pi's per-path queue with its write and edit tools. */
const withFile: ToolContext["withFile"] = (path, write) => withFileMutationQueue(path, write);

/** A tool that works in the session's folder: the review folders live there. */
function folderTool<TParams extends TSchema, TOutput extends TSchema, TDetails extends Record<string, unknown>>(
  tool: LiteratureTool<TParams, TOutput, TDetails>,
) {
  return {
    ...definitionOf(tool),
    async execute(
      _toolCallId: string,
      params: Static<TParams>,
      signal: AbortSignal | undefined,
      _onUpdate: unknown,
      ctx: { cwd: string },
    ) {
      const { data, text, details } = await tool.run(params, { cwd: ctx.cwd, signal, withFile });
      return structuredResult(tool.outputSchema, text, data, details);
    },
  };
}

export const createLiteratureReportTool = () => folderTool(literatureReportTool);
export const createLiteratureReviewsTool = () => folderTool(literatureReviewsTool);
export const createLiteratureReviewRecordTool = () => folderTool(literatureReviewRecordTool);
