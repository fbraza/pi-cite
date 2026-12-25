// Runs the component tests (`test/*.test.tsx`) from a copy of the plugin in a folder of its own, without node_modules.
// Why: `componentPage` loads the plugin from the folder its test file is in, and Pi Roam 1.12.0's build of a plugin
// refuses a built-in's contract (`"@earendil-works/pi-roam/v1/environments": outside the plugin's root`, here from
// `contract.ts` and `server.ts`) when the Pi Roam running the tests lies below that folder, as this plugin's
// devDependency does in `node_modules`. Pi Roam itself still runs from this folder's node_modules: only the plugin's
// files move, as in `server.test.ts` (`pluginCopy`). Arguments go on to `node --test` (`--test-name-pattern=…`).
// Remove once https://github.com/earendil-works/pi/issues/13690 is fixed: `test:page` then runs the tests in place again.
import { spawnSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readdirSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
// A real path, as the server makes its own folders (on macOS the temporary folder is behind a link).
const temporary = realpathSync(mkdtempSync(join(tmpdir(), "pi-cite-page-")));
let status = 1;
try {
	const copy = join(temporary, "pi-cite");
	mkdirSync(copy);
	for (const name of readdirSync(ROOT))
		if (/\.(ts|tsx|css|json)$/.test(name) && name !== "package-lock.json") cpSync(join(ROOT, name), join(copy, name));
	cpSync(join(ROOT, "test"), join(copy, "test"), { recursive: true });
	const run = spawnSync(
		process.execPath,
		[
			"--disable-warning=ExperimentalWarning",
			// By its address: the copy has no node_modules to find it in.
			`--import=${import.meta.resolve("@earendil-works/pi-roam/v1/testing/register")}`,
			"--test",
			"--test-timeout=120000",
			"--test-force-exit",
			...process.argv.slice(2),
			"test/*.test.tsx",
		],
		{ cwd: copy, stdio: "inherit" },
	);
	status = run.status ?? 1;
} finally {
	rmSync(temporary, { recursive: true, force: true });
}
process.exit(status);
