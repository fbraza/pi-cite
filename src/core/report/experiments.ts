/**
 * Preclinical experiment extraction, ported from the skill's extract_experiments.py.
 *
 * Parses titles and abstracts with keyword matching to classify in vitro / in vivo work and to
 * pull out cell lines, assays, animal models, endpoints and finding sentences.
 */
import {
  ANIMAL_MODEL_KEYWORDS,
  ASSAY_KEYWORDS,
  CELL_LINE_NAMES,
  ENDPOINT_KEYWORDS,
  FINDING_KEYWORDS,
  IN_VITRO_KEYWORDS,
  IN_VIVO_KEYWORDS,
} from "./keywords.ts";
import { PY_SPACE_CLASS, pySplit, pyStrip, type Experiment, type ExperimentType, type ReportPaper } from "./types.ts";

const patterns = new Map<string, RegExp>();

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&");
}

/**
 * Python's `\b` for str patterns: a boundary between a Unicode word character (letter, number or
 * underscore) and anything else. JavaScript's `\b` only knows ASCII word characters, so "βHeLa"
 * would contain the word "HeLa" there but not in Python.
 */
const WORD = "[\\p{L}\\p{N}_]";
const BOUNDARY = `(?:(?<=${WORD})(?!${WORD})|(?<!${WORD})(?=${WORD}))`;

/** `\b` + re.escape(keyword) + `\b`, compiled once per keyword. */
function wordPattern(keyword: string): RegExp {
  let pattern = patterns.get(keyword);
  if (!pattern) {
    pattern = new RegExp(`${BOUNDARY}${escapeRegExp(keyword)}${BOUNDARY}`, "u");
    patterns.set(keyword, pattern);
  }
  return pattern;
}

/** Whether any keyword matches as a whole word; case-insensitive by lowercasing both sides. */
export function keywordMatch(text: string, keywords: readonly string[], caseSensitive = false): boolean {
  const haystack = caseSensitive ? text : text.toLowerCase();
  return keywords.some((keyword) => wordPattern(caseSensitive ? keyword : keyword.toLowerCase()).test(haystack));
}

export function classifyExperimentType(text: string): ExperimentType {
  let hasInVitro = keywordMatch(text, IN_VITRO_KEYWORDS);
  const hasInVivo = keywordMatch(text, IN_VIVO_KEYWORDS);
  if (!hasInVitro) hasInVitro = CELL_LINE_NAMES.some((name) => wordPattern(name).test(text));
  if (hasInVitro && hasInVivo) return "both";
  if (hasInVitro) return "in_vitro";
  if (hasInVivo) return "in_vivo";
  return "unclassified";
}

const SENTENCE_BREAK = new RegExp(`(?<=[.!?])${PY_SPACE_CLASS}+`, "u");

function sentences(text: string): string[] {
  return text.split(SENTENCE_BREAK).map(pyStrip);
}

function wordCount(sentence: string): number {
  return pySplit(sentence).length;
}

/** Cut at 300 code points, as Python slices, never inside a surrogate pair. */
function clip(sentence: string): string {
  const chars = Array.from(sentence);
  return chars.length > 300 ? chars.slice(0, 297).join("") + "..." : sentence;
}

function categories(text: string, groups: Readonly<Record<string, readonly string[]>>): string[] {
  return Object.entries(groups)
    .filter(([, keywords]) => keywordMatch(text, keywords))
    .map(([category]) => category)
    .sort();
}

/** Finding sentences that also mention a context keyword. */
function findingSentences(text: string, contextKeywords: readonly string[]): string[] {
  return sentences(text)
    .filter((sentence) => wordCount(sentence) >= 8)
    .filter((sentence) => keywordMatch(sentence, FINDING_KEYWORDS) && keywordMatch(sentence, contextKeywords))
    .map(clip)
    .slice(0, 3);
}

/** General key finding sentences. */
function findings(text: string): string[] {
  return sentences(text)
    .filter((sentence) => wordCount(sentence) >= 8 && keywordMatch(sentence, FINDING_KEYWORDS))
    .map(clip)
    .slice(0, 5);
}

export function extractInVitro(text: string) {
  return {
    cell_lines: CELL_LINE_NAMES.filter((name) => wordPattern(name).test(text)).sort(),
    assays: categories(text, ASSAY_KEYWORDS),
    findings: findingSentences(text, IN_VITRO_KEYWORDS),
  };
}

export function extractInVivo(text: string) {
  return {
    animal_models: categories(text, ANIMAL_MODEL_KEYWORDS),
    endpoints: categories(text, ENDPOINT_KEYWORDS),
    findings: findingSentences(text, IN_VIVO_KEYWORDS),
  };
}

export type ExtractionCounts = {
  processed: number;
  in_vitro: number;
  in_vivo: number;
  both: number;
  unclassified: number;
};

/** Extract one experiment record per paper, from its title and abstract. */
export function extractAllExperiments(papers: readonly ReportPaper[]): { experiments: Experiment[]; counts: ExtractionCounts } {
  const experiments = papers.map((paper): Experiment => {
    const text = `${paper.title ?? ""} ${paper.abstract ?? ""}`;
    const inVitro = extractInVitro(text);
    const inVivo = extractInVivo(text);
    const general = findings(text);
    return {
      pmid: paper.pmid ?? "",
      doi: paper.doi ?? "",
      title: paper.title ?? "",
      authors: paper.authors ?? "",
      publication_date: paper.publication_date ?? "",
      experiment_type: classifyExperimentType(text),
      cell_lines: inVitro.cell_lines.join("; "),
      assays: inVitro.assays.join("; "),
      in_vitro_findings: inVitro.findings.slice(0, 3).join(" | "),
      animal_models: inVivo.animal_models.join("; "),
      endpoints: inVivo.endpoints.join("; "),
      in_vivo_findings: inVivo.findings.slice(0, 3).join(" | "),
      key_findings: general.slice(0, 3).join(" | "),
    };
  });
  return { experiments, counts: countExperiments(experiments) };
}

/** The summary extract_all_experiments printed: papers per experiment type. */
export function countExperiments(experiments: readonly Pick<Experiment, "experiment_type">[]): ExtractionCounts {
  const count = (type: ExperimentType) => experiments.filter((experiment) => experiment.experiment_type === type).length;
  const counts = { processed: experiments.length, in_vitro: count("in_vitro"), in_vivo: count("in_vivo"), both: count("both"), unclassified: 0 };
  counts.unclassified = counts.processed - counts.in_vitro - counts.in_vivo - counts.both;
  return counts;
}
