// Keyword dictionaries copied verbatim from the skill's extract_experiments.py.

// In vitro indicators
export const IN_VITRO_KEYWORDS: readonly string[] = [
  "cell line",
  "cell lines",
  "cell culture",
  "in vitro",
  "cultured cells",
  "transfect",
  "transduct",
  "knockdown",
  "overexpress",
  "overexpression",
  "siRNA",
  "shRNA",
  "CRISPR",
  "sgRNA",
  "co-culture",
  "monolayer",
  "spheroid",
  "organoid"
];

// Common cell line names (matched case-sensitively)
export const CELL_LINE_NAMES: readonly string[] = [
  "MCF-7",
  "MCF7",
  "MDA-MB-231",
  "MDA-MB-468",
  "T47D",
  "BT-474",
  "BT474",
  "BT-549",
  "BT549",
  "MDA-MB-453",
  "CAL-51",
  "HCC1937",
  "HCC1806",
  "SK-BR-3",
  "SKBR3",
  "ZR-75",
  "4T1",
  "EMT6",
  "HeLa",
  "HEK293",
  "HEK-293",
  "293T",
  "HEK293T",
  "A549",
  "H1299",
  "H460",
  "H1975",
  "PC9",
  "HCC827",
  "HCT116",
  "HT29",
  "SW480",
  "SW620",
  "LoVo",
  "Caco-2",
  "U87",
  "U251",
  "T98G",
  "LN229",
  "PC3",
  "PC-3",
  "LNCaP",
  "DU145",
  "22Rv1",
  "VCaP",
  "K562",
  "HL60",
  "HL-60",
  "Jurkat",
  "THP-1",
  "U937",
  "HepG2",
  "Hep3B",
  "Huh7",
  "SMMC-7721",
  "PANC-1",
  "MiaPaCa-2",
  "BxPC-3",
  "AsPC-1",
  "A375",
  "SK-MEL-28",
  "B16",
  "B16F10",
  "OVCAR3",
  "SKOV3",
  "A2780",
  "CHO",
  "NIH3T3",
  "3T3",
  "COS-7",
  "Raji",
  "Ramos",
  "Daudi",
  "SH-SY5Y",
  "Neuro-2a",
  "N2a",
  "RAW264.7",
  "RAW 264.7",
  "J774"
];

// Assay keyword categories
export const ASSAY_KEYWORDS: Readonly<Record<string, readonly string[]>> = {
  "viability": [
    "viability",
    "MTT",
    "CCK-8",
    "CCK8",
    "WST",
    "cell counting",
    "CellTiter",
    "MTS",
    "XTT",
    "alamarBlue",
    "resazurin",
    "cytotoxicity",
    "IC50",
    "EC50",
    "dose-response"
  ],
  "proliferation": [
    "proliferation",
    "colony formation",
    "clonogenic",
    "BrdU",
    "EdU",
    "Ki-67",
    "Ki67",
    "cell growth",
    "growth curve",
    "doubling time"
  ],
  "apoptosis": [
    "apoptosis",
    "annexin",
    "caspase",
    "TUNEL",
    "cell death",
    "sub-G1",
    "programmed cell death",
    "Bcl-2",
    "BAX",
    "cleaved PARP",
    "cytochrome c release"
  ],
  "migration_invasion": [
    "migration",
    "invasion",
    "wound healing",
    "transwell",
    "Boyden",
    "scratch assay",
    "chemotaxis",
    "Matrigel"
  ],
  "gene_expression": [
    "qPCR",
    "RT-PCR",
    "real-time PCR",
    "qRT-PCR",
    "mRNA expression",
    "RNA-seq",
    "RNAseq",
    "transcriptom",
    "gene expression",
    "Northern blot"
  ],
  "protein_analysis": [
    "Western blot",
    "immunoblot",
    "ELISA",
    "immunoprecipitation",
    "phosphorylation",
    "Co-IP",
    "pull-down",
    "mass spectrometry",
    "proteomics",
    "immunofluorescence"
  ],
  "flow_cytometry": [
    "flow cytometry",
    "FACS",
    "cell cycle",
    "cell sorting",
    "intracellular staining",
    "surface marker"
  ],
  "reporter": [
    "luciferase",
    "reporter assay",
    "GFP",
    "fluorescent reporter",
    "dual-luciferase",
    "beta-galactosidase"
  ],
  "cell_signaling": [
    "signaling assay",
    "signaling pathway analysis",
    "phospho-",
    "kinase activity",
    "kinase assay",
    "pathway activation assay",
    "phosphoproteomics"
  ]
};

// In vivo indicators
export const IN_VIVO_KEYWORDS: readonly string[] = [
  "in vivo",
  "mouse",
  "mice",
  "murine",
  "rat",
  "rats",
  "xenograft",
  "allograft",
  "PDX",
  "patient-derived xenograft",
  "orthotopic",
  "subcutaneous",
  "tumor-bearing",
  "nude mice",
  "BALB/c",
  "C57BL/6",
  "SCID",
  "NSG",
  "NOD",
  "transgenic",
  "knockout mice",
  "knock-in",
  "animal model",
  "animal experiment",
  "preclinical model"
];

// Animal model categories
export const ANIMAL_MODEL_KEYWORDS: Readonly<Record<string, readonly string[]>> = {
  "xenograft": [
    "xenograft",
    "subcutaneous tumor",
    "subcutaneous implant",
    "orthotopic implant",
    "orthotopic model",
    "human tumor",
    "nude mice xenograft"
  ],
  "pdx": [
    "PDX",
    "patient-derived xenograft",
    "patient-derived model"
  ],
  "syngeneic": [
    "syngeneic",
    "allograft",
    "immunocompetent",
    "4T1",
    "CT26",
    "B16",
    "MC38",
    "LLC",
    "EMT6"
  ],
  "transgenic": [
    "transgenic",
    "knockout",
    "knock-in",
    "conditional knockout",
    "Cre-lox",
    "GEMM",
    "genetically engineered"
  ],
  "metastasis": [
    "metastasis model",
    "tail vein injection",
    "intracardiac",
    "metastatic",
    "lung metastasis",
    "liver metastasis",
    "spontaneous metastasis"
  ]
};

// In vivo endpoint categories
export const ENDPOINT_KEYWORDS: Readonly<Record<string, readonly string[]>> = {
  "tumor_growth": [
    "tumor volume",
    "tumor growth",
    "tumor weight",
    "tumor size",
    "tumor regression",
    "tumor inhibition",
    "anti-tumor",
    "tumor growth inhibition",
    "TGI"
  ],
  "survival": [
    "survival",
    "overall survival",
    "Kaplan-Meier",
    "median survival",
    "survival rate",
    "lifespan"
  ],
  "biomarker": [
    "biomarker",
    "serum level",
    "plasma level",
    "circulating",
    "pharmacodynamic",
    "PD marker"
  ],
  "imaging": [
    "bioluminescence",
    "in vivo imaging",
    "PET",
    "MRI",
    "CT scan",
    "IVIS",
    "fluorescence imaging",
    "ultrasound"
  ],
  "histology": [
    "histology",
    "immunohistochemistry",
    "IHC",
    "H&E",
    "histopathology",
    "tissue staining",
    "TUNEL staining"
  ],
  "pharmacokinetics": [
    "pharmacokinetic",
    "PK",
    "half-life",
    "bioavailability",
    "AUC",
    "Cmax",
    "clearance",
    "distribution"
  ],
  "toxicity": [
    "toxicity",
    "body weight",
    "adverse",
    "tolerability",
    "maximum tolerated dose",
    "MTD",
    "safety",
    "organ toxicity"
  ]
};

// Finding / result keywords
export const FINDING_KEYWORDS: readonly string[] = [
  "significantly",
  "inhibited",
  "reduced",
  "suppressed",
  "attenuated",
  "enhanced",
  "increased",
  "promoted",
  "induced",
  "abolished",
  "demonstrated",
  "showed",
  "revealed",
  "observed",
  "decreased",
  "elevated",
  "impaired",
  "restored",
  "abrogated",
  "potentiated",
  "synergistic",
  "additive",
  "antagonistic"
];
