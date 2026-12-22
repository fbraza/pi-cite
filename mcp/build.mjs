// Builds the published package: one file with the shared core and every dependency inside, and the literature skill
// with this host's page on calling the tools.
import { copyFileSync, cpSync, rmSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const path = (relative) => fileURLToPath(new URL(relative, import.meta.url));

rmSync(path("dist"), { recursive: true, force: true });
await build({
  entryPoints: [path("src/server.ts")],
  outfile: path("dist/server.js"),
  bundle: true,
  platform: "node",
  format: "esm",
  target: "node22",
  banner: { js: "#!/usr/bin/env node" },
  logLevel: "warning",
});
cpSync(path("../skills/literature"), path("dist/skill"), { recursive: true, filter: (source) => !source.endsWith(".DS_Store") });
copyFileSync(path("calling-the-tools.md"), path("dist/skill/references/calling-the-tools.md"));
copyFileSync(path("../LICENSE"), path("LICENSE"));
