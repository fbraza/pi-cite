import { isAbsolute, resolve } from "node:path";

/** Models sometimes prefix paths with @, as in file mentions. */
export function resolvePath(cwd: string | undefined, path: string): string {
  const plain = path.startsWith("@") ? path.slice(1) : path;
  if (cwd !== undefined) return resolve(cwd, plain);
  if (!isAbsolute(plain)) throw new Error(`Give an absolute path: ${plain} has no working directory to resolve from`);
  return resolve(plain);
}

/** The folder that holds literature_review/: base_dir, else the working directory. */
export function resolveBaseDir(cwd: string | undefined, baseDir: string | undefined): string {
  const given = baseDir ?? cwd;
  if (given === undefined) throw new Error("Give base_dir: the absolute path of the project folder that holds literature_review/");
  return resolvePath(cwd, given);
}
