/** The shared literature tools and the literature skill over MCP, on stdin and stdout. */
import { readdirSync, readFileSync } from "node:fs";
import { fromJsonSchema, McpServer } from "@modelcontextprotocol/server";
import { serveStdio } from "@modelcontextprotocol/server/stdio";
import type { TSchema } from "typebox";
import { checkedData } from "../../src/core/checked-data.ts";
import { credentialsFromEnv } from "../../src/core/context.ts";
import { literatureTools, type LiteratureTool } from "../../src/core/tools.ts";

/** Pi Roam gives up on a call after 30 seconds; the first read of a Zotero library can take longer. */
const OWNERSHIP_DEADLINE_MS = 20_000;

/** Pi Roam puts the first line in the agent's prompt, so it says when to use the skill. */
const INSTRUCTIONS = `Literature research (PubMed, Zotero, Europe PMC). For any literature search, citation check or review, call literature_guide first and follow it.
Results are in structuredContent. A failed call resolves with isError: true and the reason in content[0].text.`;

const { version } = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")) as { version: string };

/** Read once: an update of the package must not mix two versions of the skill in a running server. */
const skillFolder = new URL("skill/", import.meta.url);
const skill = new Map(readdirSync(skillFolder, { recursive: true, encoding: "utf8" })
  .filter((file) => file.endsWith(".md")).sort()
  .map((file) => [file, readFileSync(new URL(file, skillFolder), "utf8")]));

/** This server has no working directory of the caller's, so its file paths must be absolute. */
function parametersOf(tool: LiteratureTool): object {
  const parameters = structuredClone(tool.parameters) as { properties: Record<string, { description?: string }> };
  const { base_dir, output_dir, papers_path } = parameters.properties;
  if (base_dir) base_dir.description = "Absolute path of the project folder that holds literature_review/, on the machine this server runs on. Required.";
  if (output_dir) output_dir.description = "Deprecated: use review_name. Absolute path of a folder to write the report files to, on the machine this server runs on.";
  if (papers_path) papers_path.description = "Absolute path of a JSON file holding the papers, on the machine this server runs on: an array, or an object with a papers array.";
  return parameters;
}

function createServer(): McpServer {
  const server = new McpServer({ name: "pi-cite", title: "Literature", version }, { instructions: INSTRUCTIONS });

  server.registerTool("literature_guide", {
    title: "Literature Guide",
    description: "Read the literature skill: how to search, screen, verify and report. Without file, SKILL.md, which names the reference files to read next. Call it first for any literature task.",
    inputSchema: fromJsonSchema<{ file?: string }>({ type: "object", properties: { file: { enum: [...skill.keys()], description: "The file to read (default SKILL.md)." } } }),
    outputSchema: fromJsonSchema({ type: "object", properties: { text: { type: "string" } }, required: ["text"] }),
    annotations: { readOnlyHint: true, openWorldHint: false },
  }, ({ file = "SKILL.md" }) => {
    const text = skill.get(file)!;
    return { content: [{ type: "text", text }], structuredContent: { text } };
  });

  for (const tool of literatureTools as readonly LiteratureTool<TSchema>[]) {
    server.registerTool(tool.name, {
      title: tool.label,
      description: tool.description,
      inputSchema: fromJsonSchema(parametersOf(tool)),
      outputSchema: fromJsonSchema(tool.outputSchema),
      annotations: tool.annotations,
    }, async (args, { mcpReq: { signal } }) => {
      const { data } = await tool.run(args as never, {
        signal,
        credentials: credentialsFromEnv(process.env),
        ownershipDeadlineMs: OWNERSHIP_DEADLINE_MS,
      });
      const structuredContent = checkedData(tool.outputSchema, data) as Record<string, unknown>;
      return { content: [{ type: "text", text: JSON.stringify(structuredContent) }], structuredContent };
    });
  }
  return server;
}

serveStdio(createServer, { onerror: (error) => console.error(error) });
// The host closed the connection: a library scan still running must not keep the process alive.
process.stdin.once("close", () => process.exit(0));
