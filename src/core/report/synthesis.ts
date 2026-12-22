/**
 * Unified literature synthesis helpers, ported from the skill's synthesis.py.
 *
 * Combines general literature review summarisation with the preclinical extraction summary used
 * by the merged literature workflow.
 */
import { or, pyDecimal, truthy, type Experiment, type ReportMode, type ReportPaper } from "./types.ts";

export type StudyType =
  | "Systematic review / meta-analysis"
  | "Randomized controlled trial"
  | "Clinical study"
  | "Preprint"
  | "In vitro + in vivo"
  | "In vivo"
  | "In vitro"
  | "Observational / other";

export type EvidenceQuality = "High" | "Moderate" | "Preliminary" | "Preliminary (preprint)";

/** PubMed marks a preprint's own record with a publication type; the published paper's record has none. */
function isPreprint(paper: ReportPaper): boolean {
  return truthy(paper.is_preprint)
    || (Array.isArray(paper.publication_types) && paper.publication_types.some((type) => String(type).toLowerCase() === "preprint"));
}

export function classifyStudyType(paper: ReportPaper): StudyType {
  const publicationTypes = Array.isArray(paper.publication_types)
    ? paper.publication_types.map((type) => String(type).toLowerCase())
    : [];
  const text = publicationTypes.join(" ");
  if (text.includes("meta-analysis") || text.includes("systematic review")) return "Systematic review / meta-analysis";
  if (text.includes("randomized controlled trial")) return "Randomized controlled trial";
  if (text.includes("clinical trial")) return "Clinical study";
  if (isPreprint(paper)) return "Preprint";

  const abstract = `${paper.title ?? ""} ${paper.abstract ?? ""}`.toLowerCase();
  if (["xenograft", "mouse", "mice", "in vivo"].some((term) => abstract.includes(term))) {
    if (["cell line", "in vitro", "organoid"].some((term) => abstract.includes(term))) return "In vitro + in vivo";
    return "In vivo";
  }
  if (["cell line", "in vitro", "organoid", "crispr"].some((term) => abstract.includes(term))) return "In vitro";
  return "Observational / other";
}

export function classifyEvidenceQuality(paper: ReportPaper): EvidenceQuality {
  // Whatever its design, a preprint has not been peer reviewed.
  if (isPreprint(paper)) return "Preliminary (preprint)";
  const studyType = classifyStudyType(paper);
  if (studyType === "Systematic review / meta-analysis" || studyType === "Randomized controlled trial") return "High";
  if (studyType === "Clinical study" || studyType === "In vitro + in vivo") return "Moderate";
  if (studyType === "In vivo") return "Moderate";
  return "Preliminary";
}

/**
 * collections.Counter as a plain object, in first-seen order. Counting in a Map keeps values such
 * as "constructor" or "__proto__" from reading or replacing Object.prototype members.
 */
export function countBy(values: Iterable<string>): Record<string, number> {
  const counts = new Map<string, number>();
  for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1);
  return Object.fromEntries(counts);
}

export type PaperSummary = {
  total_papers: number;
  study_type_breakdown: Record<string, number>;
  evidence_quality_breakdown: Record<string, number>;
  year_range: [number, number] | null;
};

export function summarizePapers(papers: readonly ReportPaper[]): PaperSummary {
  // str(year).isdigit() then int(year): digits of any script count, such as "２０２４".
  const years = papers
    .map((paper) => pyDecimal(String(paper.year ?? "")))
    .filter((year): year is number => year !== undefined);
  return {
    total_papers: papers.length,
    study_type_breakdown: countBy(papers.map(classifyStudyType)),
    evidence_quality_breakdown: countBy(papers.map(classifyEvidenceQuality)),
    year_range: years.length ? [Math.min(...years), Math.max(...years)] : null,
  };
}

function breakdown(counts: Record<string, number>): string {
  return Object.entries(counts).map(([key, value]) => `${key} (${value})`).join(", ");
}

export function generateNarrative(papers: readonly ReportPaper[], topic = ""): string {
  const summary = summarizePapers(papers);
  const lead = topic ? `Literature synthesis for **${topic}**.` : "Literature synthesis.";
  const lines = [lead, "", `- Papers reviewed: ${summary.total_papers}`];
  if (summary.year_range) lines.push(`- Year range: ${summary.year_range[0]}-${summary.year_range[1]}`);
  if (truthy(summary.study_type_breakdown)) lines.push(`- Study types: ${breakdown(summary.study_type_breakdown)}`);
  if (truthy(summary.evidence_quality_breakdown)) {
    lines.push(`- Evidence quality: ${breakdown(summary.evidence_quality_breakdown)}`);
  }
  const topTitles = papers.slice(0, 5).map((paper) => paper.title ?? "Untitled");
  if (topTitles.length) {
    lines.push("", "Top prioritised papers:");
    lines.push(...topTitles.map((title, index) => `${index + 1}. ${title}`));
  }
  return lines.join("\n");
}

export type Synthesis = PaperSummary & {
  mode: ReportMode;
  topic: string;
  narrative_markdown: string;
  experiment_type_breakdown?: Record<string, number>;
  model_systems?: Record<string, number>;
};

export function synthesizeLiterature(
  papers: readonly ReportPaper[],
  experiments: readonly Experiment[] | undefined,
  topic = "",
  mode: ReportMode = "general",
): Synthesis {
  const synthesis: Synthesis = {
    ...summarizePapers(papers),
    mode,
    topic,
    narrative_markdown: generateNarrative(papers, topic),
  };
  if (experiments && experiments.length) {
    synthesis.experiment_type_breakdown = countBy(experiments.map((experiment) => experiment.experiment_type ?? "unclassified"));
    synthesis.model_systems = countBy(
      experiments
        .map((experiment) => or(experiment.cell_lines, experiment.animal_models))
        .filter((system): system is string => truthy(system)),
    );
  }
  return synthesis;
}
