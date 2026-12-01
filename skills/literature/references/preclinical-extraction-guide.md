# Experiment Extraction Guide

**Workflow:** literature
**Purpose:** How the `literature_report` tool classifies in vitro and in vivo experiments from paper titles and abstracts, and the limits of that classification.

---

## Overview

With `mode: "preclinical"` and no `experiments` supplied, `literature_report` extracts one experiment record per paper and classifies it as:
- **in_vitro**: only cell-based experiments reported
- **in_vivo**: only animal model experiments reported
- **both**: both in vitro and in vivo experiments reported
- **unclassified**: insufficient information to classify

Extraction is keyword-based (no model calls) and reads the title plus abstract. It is fast and reproducible, and has known limitations (see below). The records are written to `experiment_extraction.csv` and to `experiments` in `analysis_object.json`; the tool returns per-type counts in `extraction`.

---

## Matching rules

- Keywords match as whole words: a keyword must not be part of a longer word. Letters and digits of any script count as word characters, so "βHeLa" does not contain "HeLa".
- Matching ignores case, except for cell line names, which match exactly as written (so `CHO` does not match "cho").
- A paper is in vitro when it matches an in vitro indicator or names a known cell line, and in vivo when it matches an in vivo indicator.

## Dictionaries

### In vitro indicators

`cell line(s)`, `cell culture`, `in vitro`, `cultured cells`, `transfect`, `transduct`, `knockdown`, `overexpress(ion)`, `siRNA`, `shRNA`, `CRISPR`, `sgRNA`, `co-culture`, `monolayer`, `spheroid`, `organoid`.

### Cell lines

79 common lines, including MCF-7, MDA-MB-231, T47D, 4T1, HeLa, HEK293(T), A549, H1299, PC9, HCT116, HT29, SW480, U87, U251, PC3, LNCaP, DU145, K562, Jurkat, THP-1, HepG2, Huh7, PANC-1, A375, B16F10, OVCAR3, SKOV3, CHO, NIH3T3, SH-SY5Y, and RAW264.7. Only these names fill the **Model System** column for in vitro work.

### In vivo indicators

`in vivo`, `mouse`, `mice`, `murine`, `rat(s)`, `xenograft`, `allograft`, `PDX`, `patient-derived xenograft`, `orthotopic`, `subcutaneous`, `tumor-bearing`, `nude mice`, `BALB/c`, `C57BL/6`, `SCID`, `NSG`, `NOD`, `transgenic`, `knockout mice`, `knock-in`, `animal model`, `animal experiment`, `preclinical model`.

### Categories

Each category is reported when any of its keywords match.

| Field | Categories |
|---|---|
| `assays` | viability, proliferation, apoptosis, migration_invasion, gene_expression, protein_analysis, flow_cytometry, reporter, cell_signaling |
| `animal_models` | xenograft, pdx, syngeneic, transgenic, metastasis |
| `endpoints` | tumor_growth, survival, biomarker, imaging, histology, pharmacokinetics, toxicity |

For example, `viability` covers MTT, CCK-8, CellTiter, IC50 and dose-response; `tumor_growth` covers tumor volume, tumor weight and TGI.

### Finding sentences

Sentences of at least 8 words that contain a result verb such as *significantly*, *inhibited*, *reduced*, *increased*, *induced*, *showed*, *revealed*, *restored*, or *synergistic*. They are cut to 300 characters.
- `key_findings`: up to 3 such sentences.
- `in_vitro_findings` / `in_vivo_findings`: up to 3 that also mention an in vitro / in vivo indicator.

---

## Output fields

| Field | Description |
|---|---|
| `pmid`, `doi`, `title`, `authors`, `publication_date` | Copied from the paper |
| `experiment_type` | in_vitro / in_vivo / both / unclassified |
| `cell_lines` | `; `-separated cell lines found |
| `assays` | `; `-separated assay categories |
| `in_vitro_findings` | ` \| `-separated finding sentences |
| `animal_models` | `; `-separated animal model categories |
| `endpoints` | `; `-separated endpoint categories |
| `in_vivo_findings` | ` \| `-separated finding sentences |
| `key_findings` | ` \| `-separated finding sentences |

In the summary table, **Model System** is the cell lines, or the animal model categories when no cell line was found; **Assay/Endpoint** joins assays and endpoints; **Finding Direction** is `key_findings`.

---

## Known limitations

### 1. Abstract-only extraction
Only the title and abstract are read, not Europe PMC excerpts. Papers that describe experiments only in their methods or results are classified as "unclassified".

### 2. Keyword sensitivity
- **False positives:** a paper mentioning "mouse model" as background, not as an experiment performed, is classified as in vivo.
- **False negatives:** cell lines or animal models missing from the dictionaries are not found.

### 3. No quantitative extraction
Doses, IC50 values, tumor volumes, and statistical significance are not extracted, only qualitative classification.

### 4. Language dependency
Only English abstracts are supported. Other languages are classified as "unclassified".

### 5. High "unclassified" rate for some targets
For niche targets or highly mechanistic papers (structural biology, computational studies), most papers may be unclassified. This is expected behavior, not a bug.

---

## Correcting extraction

The dictionaries are fixed in the extension. When extraction misses or mislabels a paper, curate the records yourself: start from `experiments` in `analysis_object.json`, correct the fields from the abstract or Europe PMC excerpts, and call `literature_report` again with `mode: "preclinical"` and your `experiments`. Curated records are matched to papers by PMID, then DOI (a string PMID matches only a string PMID), so give each one the paper's identifier; papers without either get no experiment columns. Your records are written to `experiment_extraction.csv` like extracted ones, and the response carries their per-type counts. Note curated rows in `search_log.md`.

---

## References

- Keyword extraction approach inspired by: Lever J, et al. (2019) *PLOS Biol*, text mining for biomedical literature
- Cell line nomenclature: ATCC (https://www.atcc.org/)
- Animal model terminology: NCI Thesaurus (https://ncithesaurus.nci.nih.gov/)
