import { Type, type Static } from "typebox";
import type { CallContext } from "./context.ts";
import type { PubmedSearchOutput } from "./output-schemas.ts";
import {
  fetchJson,
  fetchText,
  normalizeDoi,
  normalizePmcid,
  pickAll,
  pickOne,
  unique,
} from "./shared.ts";
import type { PaperRecord } from "./types.ts";

export const PUBMED_SEARCH_PARAMS = Type.Object({
  query: Type.String({
    description:
      "PubMed query string (supports field tags like [tiab], [mh], [pt])",
  }),
  max_results: Type.Optional(
    Type.Number({
      description: "Maximum results to return (default 20, max 200)",
    }),
  ),
  date_from: Type.Optional(
    Type.String({ description: "Start date as YYYY/MM/DD" }),
  ),
  date_to: Type.Optional(
    Type.String({ description: "End date as YYYY/MM/DD" }),
  ),
  publication_types: Type.Optional(
    Type.Array(Type.String({ description: "PubMed publication type" })),
  ),
  fetch_abstracts: Type.Optional(
    Type.Boolean({ description: "Whether to fetch abstracts (default true)" }),
  ),
  sort: Type.Optional(
    Type.Union([
      Type.Literal("relevance"),
      Type.Literal("pub_date"),
      Type.Literal("first_author"),
    ]),
  ),
});

export type PubmedSearchParams = Static<typeof PUBMED_SEARCH_PARAMS>;

function addNcbiApiKey(url: URL, { credentials }: CallContext): void {
  if (credentials?.ncbiApiKey) url.searchParams.set("api_key", credentials.ncbiApiKey);
}

export function normalizePubmedQuery(
  query: string,
  publicationTypes?: string[],
  dateFrom?: string,
  dateTo?: string,
): string {
  const fragments = [query.trim()].filter(Boolean);
  if (publicationTypes && publicationTypes.length > 0) {
    fragments.push(
      `(${publicationTypes.map((item) => `\"${item}\"[Publication Type]`).join(" OR ")})`,
    );
  }
  if (dateFrom || dateTo) {
    const start = dateFrom ?? "1000/01/01";
    const end = dateTo ?? "3000/12/31";
    fragments.push(`(${start}:${end}[Date - Publication])`);
  }
  return fragments.join(" AND ");
}

/**
 * Authors in list order, one per <Author> element, so a name never borrows parts from the next
 * author. A person is "ForeName LastName" (Initials when there is no ForeName, LastName alone when
 * there is neither); a group is its CollectiveName.
 */
export function parseAuthors(articleXml: string): string[] {
  const names = Array.from(articleXml.matchAll(/<Author\b[^>]*>([\s\S]*?)<\/Author>/gi), ([, author = ""]) => {
    const last = pickOne(/<LastName>([\s\S]*?)<\/LastName>/i, author);
    if (last) {
      const fore = pickOne(/<ForeName>([\s\S]*?)<\/ForeName>/i, author) ?? pickOne(/<Initials>([\s\S]*?)<\/Initials>/i, author);
      return [fore, last].filter(Boolean).join(" ");
    }
    return pickOne(/<CollectiveName>([\s\S]*?)<\/CollectiveName>/i, author);
  });
  return unique(names);
}

export function parsePubmedArticle(articleXml: string): PaperRecord {
  const pmid = pickOne(/<PMID[^>]*>(.*?)<\/PMID>/i, articleXml);
  const title =
    pickOne(/<ArticleTitle>([\s\S]*?)<\/ArticleTitle>/i, articleXml) ??
    "Untitled";
  const abstractSections = pickAll(
    /<AbstractText[^>]*>([\s\S]*?)<\/AbstractText>/gi,
    articleXml,
  );
  const abstract = abstractSections.join(" ").trim() || undefined;
  const journal =
    pickOne(/<Title>([\s\S]*?)<\/Title>/i, articleXml) ??
    pickOne(/<ISOAbbreviation>(.*?)<\/ISOAbbreviation>/i, articleXml);
  const yearText =
    pickOne(/<PubDate>[\s\S]*?<Year>(\d{4})<\/Year>/i, articleXml) ??
    pickOne(/<ArticleDate[^>]*>[\s\S]*?<Year>(\d{4})<\/Year>/i, articleXml) ??
    pickOne(
      /<PubMedPubDate[^>]*PubStatus=\"pubmed\">[\s\S]*?<Year>(\d{4})<\/Year>/i,
      articleXml,
    );
  const doi =
    normalizeDoi(
      pickOne(
        /<ELocationID[^>]*EIdType=\"doi\"[^>]*>(.*?)<\/ELocationID>/i,
        articleXml,
      ),
    ) ??
    normalizeDoi(
      pickOne(
        /<ArticleId[^>]*IdType=\"doi\"[^>]*>(.*?)<\/ArticleId>/i,
        articleXml,
      ),
    );
  const pmcid = normalizePmcid(
    pickOne(
      /<ArticleId[^>]*IdType=\"pmc\"[^>]*>(.*?)<\/ArticleId>/i,
      articleXml,
    ) ??
      pickOne(
        /<ArticleId[^>]*IdType=\"pmcid\"[^>]*>(.*?)<\/ArticleId>/i,
        articleXml,
      ),
  );
  const publicationTypes = unique(
    pickAll(
      /<PublicationType[^>]*>([\s\S]*?)<\/PublicationType>/gi,
      articleXml,
    ),
  );
  const meshTerms = unique(
    pickAll(/<DescriptorName[^>]*>([\s\S]*?)<\/DescriptorName>/gi, articleXml),
  );
  return {
    pmid,
    pmcid,
    doi,
    title,
    abstract,
    authors: parseAuthors(articleXml),
    journal,
    year: yearText ? Number(yearText) : undefined,
    publication_types: publicationTypes,
    mesh_terms: meshTerms,
    source: "pubmed",
  };
}

export function parsePubmedArticles(xml: string): PaperRecord[] {
  const chunks = xml.match(/<PubmedArticle>[\s\S]*?<\/PubmedArticle>/gi) ?? [];
  return chunks.map(parsePubmedArticle);
}

export async function lookupPubmedIdentifiers(
  pmid: string,
  context: CallContext = {},
): Promise<{ doi?: string; title?: string }> {
  const url = new URL(
    "https://eutils.ncbi.nlm.nih.gov/entrez/eutils/efetch.fcgi",
  );
  url.searchParams.set("db", "pubmed");
  url.searchParams.set("id", pmid);
  url.searchParams.set("retmode", "xml");
  addNcbiApiKey(url, context);
  const xml = await fetchText(url.toString(), context.signal);
  const article = parsePubmedArticles(xml)[0];
  return { doi: article?.doi, title: article?.title };
}

export type PubmedSearchResult = PubmedSearchOutput;

type ESearchResponse = {
  error?: unknown;
  esearchresult?: { idlist?: unknown; count?: string; ERROR?: unknown };
};

/**
 * The PMIDs of an ESearch reply. NCBI can answer HTTP 200 with an error object instead of a
 * result list; that is a failed search, never an empty one.
 */
function esearchIds(reply: ESearchResponse): string[] {
  const result = reply.esearchresult;
  const error = result?.ERROR ?? reply.error;
  if (error !== undefined) throw new Error(`PubMed search failed: ${String(error).slice(0, 200)}`);
  if (!Array.isArray(result?.idlist) || result.idlist.some((id) => typeof id !== "string")) {
    throw new Error("PubMed search failed: the response had no result list");
  }
  return result.idlist as string[];
}

export async function searchPubmed(
  params: PubmedSearchParams,
  context: CallContext = {},
): Promise<PubmedSearchResult> {
  const { signal, onProgress } = context;
  const maxResults = Math.min(
    200,
    Math.max(1, Math.floor(params.max_results ?? 20)),
  );
  const query = normalizePubmedQuery(
    params.query,
    params.publication_types,
    params.date_from,
    params.date_to,
  );
  const esearchUrl = new URL(
    "https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esearch.fcgi",
  );
  esearchUrl.searchParams.set("db", "pubmed");
  esearchUrl.searchParams.set("retmode", "json");
  esearchUrl.searchParams.set("retmax", String(maxResults));
  esearchUrl.searchParams.set("sort", params.sort ?? "relevance");
  esearchUrl.searchParams.set("term", query);
  addNcbiApiKey(esearchUrl, context);
  onProgress?.(`Searching PubMed for: ${params.query}`);
  const esearch = await fetchJson<ESearchResponse>(esearchUrl.toString(), signal);
  const ids = esearchIds(esearch);
  // The effective query (with filters) is reported even when nothing matched.
  if (ids.length === 0) {
    return { count: 0, papers: [], query, total: Number(esearch.esearchresult?.count ?? 0) };
  }
  if (params.fetch_abstracts === false) {
    const papers = ids.map((pmid) => ({
      pmid,
      title: "PubMed record",
      source: "pubmed",
    }));
    return { count: papers.length, papers, query };
  }
  const batchSize = 50;
  const papers: PaperRecord[] = [];
  for (let start = 0; start < ids.length; start += batchSize) {
    const batch = ids.slice(start, start + batchSize);
    onProgress?.(
      `Searching PubMed... found ${ids.length} PMIDs, fetching abstracts ${start + 1}-${Math.min(start + batch.length, ids.length)}...`,
    );
    const efetchUrl = new URL(
      "https://eutils.ncbi.nlm.nih.gov/entrez/eutils/efetch.fcgi",
    );
    efetchUrl.searchParams.set("db", "pubmed");
    efetchUrl.searchParams.set("retmode", "xml");
    efetchUrl.searchParams.set("id", batch.join(","));
    addNcbiApiKey(efetchUrl, context);
    const xml = await fetchText(efetchUrl.toString(), signal);
    papers.push(...parsePubmedArticles(xml));
  }
  return {
    count: papers.length,
    papers,
    query,
    total: Number(esearch.esearchresult?.count ?? papers.length),
  };
}
