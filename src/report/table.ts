/** The unified per-paper summary table, ported from the skill's generate_table.py. */
import { classifyEvidenceQuality, classifyStudyType } from "./synthesis.ts";
import { or, pySplit, pyStrip, truthy, type Experiment, type ReportMode, type ReportPaper, type TableRow } from "./types.ts";

function authorsYear(paper: ReportPaper): string {
  let authors: readonly unknown[] = [];
  const raw = or<unknown>(paper.authors, []);
  if (typeof raw === "string") authors = raw.split(";").map(pyStrip).filter(Boolean);
  else if (Array.isArray(raw)) authors = raw;
  let lead = authors.length ? String(authors[0]) : "Unknown";
  if (authors.length > 1 && !lead.includes("et al.")) lead = `${lead} et al.`;
  const year = or<unknown>(paper.year, String(paper.publication_date ?? "").slice(0, 4), "n.d.");
  return `${lead} (${String(year)})`;
}

function identifier(paper: ReportPaper): string {
  if (truthy(paper.pmid)) return `PMID:${paper.pmid}`;
  if (truthy(paper.doi)) return String(paper.doi);
  return "NA";
}

function doiUrl(doi: string): string {
  const value = doi.trim();
  return value ? `https://doi.org/${value}` : "";
}

function pmcUrl(pmcid: string): string {
  let value = pmcid.trim().toUpperCase();
  if (!value) return "";
  if (!value.startsWith("PMC")) value = `PMC${value}`;
  return `https://www.ncbi.nlm.nih.gov/pmc/articles/${value}/`;
}

function accessLink(paper: ReportPaper): string {
  return [doiUrl(String(paper.doi || "")), pmcUrl(String(paper.pmcid || ""))].filter(Boolean).join(" | ");
}

/** Collapse whitespace and cut to `limit` code points (Python slices code points, not UTF-16 units). */
export function truncate(text: unknown, limit = 160): string {
  const collapsed = pySplit(String(text || "")).join(" ");
  const chars = Array.from(collapsed);
  if (chars.length <= limit) return collapsed;
  return chars.slice(0, limit - 1).join("").trimEnd() + "…";
}

/** Python's dict key: the PMID, else the DOI. Typed, so string "1" and number 1 stay distinct. */
function experimentKey(record: { pmid?: unknown; doi?: unknown }): string | undefined {
  const key = or<unknown>(record.pmid, record.doi);
  return truthy(key) ? `${typeof key}:${String(key)}` : undefined;
}

/**
 * "No" only for a paper the ownership scan checked and did not find. A paper never checked (no
 * Zotero account, a failed scan, or beyond a partial scan) is "Unknown", not "No".
 */
function inZotero(value: unknown): "Yes" | "No" | "Unknown" {
  if (truthy(value)) return "Yes";
  return value === false ? "No" : "Unknown";
}

export class MissingEvidenceSourceError extends Error {}

/**
 * `alignedExperiments` means experiments[i] was extracted from papers[i], so each paper gets its
 * own record even without a PMID or DOI. Otherwise (curated records) papers and experiments are
 * matched by PMID, then DOI, as in generate_table.py.
 */
export function buildTableRows(
  papers: readonly ReportPaper[],
  experiments?: readonly Partial<Experiment>[],
  mode: ReportMode = "general",
  fullTextRequested = false,
  alignedExperiments = false,
): TableRow[] {
  const experimentMap = new Map<string, Partial<Experiment>>();
  for (const experiment of experiments ?? []) {
    const key = experimentKey(experiment);
    if (key) experimentMap.set(key, experiment);
  }

  return papers.map((paper, index) => {
    if (fullTextRequested && !pyStrip(String(paper.evidence_source || ""))) {
      throw new MissingEvidenceSourceError(
        `Evidence provenance is required for ${identifier(paper)} when full_text_requested is true; ` +
          "set evidence_source explicitly for every paper",
      );
    }
    const key = experimentKey(paper);
    const exp: Partial<Experiment> = alignedExperiments
      ? experiments?.[index] ?? {}
      : (key && experimentMap.get(key)) || {};
    const publicationTypes = Array.isArray(paper.publication_types)
      ? paper.publication_types.slice(0, 3).join(", ")
      : "";
    const row: TableRow = {
      "#": index + 1,
      "PMID/DOI": identifier(paper),
      "In Zotero": inZotero(paper.in_zotero),
      "Authors (year)": authorsYear(paper),
      "Key Message": truncate(paper.title || ""),
      "Key Results": truncate(or<unknown>(paper.abstract, exp.key_findings, "")),
      "Key Methods": truncate([publicationTypes, exp.assays ?? "", exp.endpoints ?? ""].filter(truthy).join("; ")),
      "Study Type": classifyStudyType(paper),
      "Evidence Quality": classifyEvidenceQuality(paper),
    };
    if (mode === "preclinical") {
      row["Experiment Type"] = exp.experiment_type ?? "";
      row["Model System"] = String(or<unknown>(exp.cell_lines, exp.animal_models, "") ?? "");
      row["Assay/Endpoint"] = [exp.assays ?? "", exp.endpoints ?? ""].filter(truthy).join("; ");
      row["Finding Direction"] = exp.key_findings ?? "";
    }
    row["DOI"] = String(paper.doi || "");
    row["Access Link"] = accessLink(paper);
    if (fullTextRequested) row["Evidence Source"] = pyStrip(String(paper.evidence_source));
    return row;
  });
}

/** One Markdown table cell: newlines become spaces and pipes are escaped, so cells never split. */
function markdownCell(value: unknown): string {
  return String(value ?? "").replace(/\r\n|[\r\n]/g, " ").replaceAll("|", "\\|");
}

export function rowsToMarkdown(rows: readonly TableRow[]): string {
  if (rows.length === 0) return "## Paper Summary Table\n\n_No papers available._\n";
  const headers = Object.keys(rows[0]!);
  const out = ["## Paper Summary Table", "", `| ${headers.join(" | ")} |`, "|" + "---|".repeat(headers.length)];
  for (const row of rows) {
    out.push(`| ${headers.map((header) => markdownCell(row[header])).join(" | ")} |`);
  }
  return out.join("\n") + "\n";
}
