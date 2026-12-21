/**
 * Loose paper records accepted by the report tool. Search results (PaperRecord) fit, and so do
 * hand-edited records: `authors` may be a "; "-separated string and `year` a string, as the
 * original Python scripts allowed.
 */
export type ReportPaper = {
  pmid?: string | number;
  pmcid?: string;
  doi?: string;
  title?: string;
  abstract?: string;
  authors?: readonly string[] | string;
  year?: number | string;
  publication_date?: string;
  publication_types?: readonly string[];
  in_zotero?: boolean;
  is_preprint?: boolean;
  evidence_source?: string;
  [key: string]: unknown;
};

export type ExperimentType = "in_vitro" | "in_vivo" | "both" | "unclassified";

export type Experiment = {
  pmid: string | number;
  doi: string;
  title: string;
  authors: readonly string[] | string;
  publication_date: string;
  experiment_type: ExperimentType | string;
  cell_lines: string;
  assays: string;
  in_vitro_findings: string;
  animal_models: string;
  endpoints: string;
  in_vivo_findings: string;
  key_findings: string;
};

export type ReportMode = "general" | "preclinical";

export type TableRow = Record<string, string | number>;

/**
 * Python's str.isspace() set. JavaScript's \s differs: it lacks U+001C–U+001F and U+0085, and
 * adds U+FEFF.
 */
const PY_SPACE = "\\t\\n\\v\\f\\r\\x1c-\\x1f \\x85\\xa0\\u1680\\u2000-\\u200a\\u2028\\u2029\\u202f\\u205f\\u3000";
const PY_SPACE_RUN = new RegExp(`[${PY_SPACE}]+`, "u");
const PY_EDGES = new RegExp(`^[${PY_SPACE}]+|[${PY_SPACE}]+$`, "gu");

/** str.strip() */
export function pyStrip(text: string): string {
  return text.replace(PY_EDGES, "");
}

/** str.split() with no separator: split on whitespace runs, dropping empty parts. */
export function pySplit(text: string): string[] {
  return text.split(PY_SPACE_RUN).filter(Boolean);
}

/** Python's re `\s` as a character class source, for building patterns. */
export const PY_SPACE_CLASS = `[${PY_SPACE}]`;

/**
 * int(text) for a str.isdigit() string of decimal digits from any script, such as "２０２４";
 * undefined otherwise. Unicode keeps each script's digits 0–9 contiguous, so a digit's value is
 * its offset from the start of its run.
 */
export function pyDecimal(text: string): number | undefined {
  if (!/^\p{Nd}+$/u.test(text)) return undefined;
  let value = 0;
  for (const char of text) {
    const code = char.codePointAt(0)!;
    let start = code;
    while (start > 0 && /^\p{Nd}$/u.test(String.fromCodePoint(start - 1))) start--;
    value = value * 10 + ((code - start) % 10);
  }
  return value;
}

/** Python truthiness: empty strings, empty arrays/objects, 0, null and undefined are false. */
export function truthy(value: unknown): boolean {
  if (Array.isArray(value)) return value.length > 0;
  if (value && typeof value === "object") return Object.keys(value).length > 0;
  return Boolean(value);
}

/** `a or b` with Python truthiness. */
export function or<T>(...values: T[]): T | undefined {
  for (const value of values) if (truthy(value)) return value;
  return values.at(-1);
}
