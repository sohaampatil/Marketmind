import { z } from "zod";
import { TtlCache } from "../utils/cache";
import { fetchJson } from "../utils/http";
import { parseReply } from "../utils/parse-reply";
import { cleanText } from "../utils/validation";

const PROVIDER = "Wikidata";
const API_URL = "https://www.wikidata.org/w/api.php";
const QUERY_URL = "https://query.wikidata.org/sparql";
const MAX_COMPANIES_CHECKED = 200;
const HOUR_MS = 60 * 60 * 1000;
const ORGANISATION_TYPE = /\b(company|companies|business|enterprise|institution|organi[sz]ation|firm|stores?)\b/i;

export interface IndustryCompany {
  id: string;
  name: string;
  description: string | null;
  matchedIndustries: string[];
  /** Number of linked Wikipedia and sister-site pages: a rough sign of how widely known it is. */
  linkedPages: number;
}

export interface IndustryCompanies {
  /** How many companies Wikidata lists, which is not how many exist. */
  totalListed: number;
  /** Most widely known first. */
  companies: IndustryCompany[];
  /** True if there were too many to rank, so a well-known company may be missing. */
  partiallyRanked: boolean;
  searchUrl: string | null;
  retrievedAt: string;
}

const itemId = z.string().regex(/^Q\d+$/);
const termSchema = z.object({ search: z.array(z.object({ id: itemId, description: z.string().optional() })) });
const searchSchema = z.object({
  query: z.object({
    searchinfo: z.object({ totalhits: z.number() }),
    search: z.array(z.object({ title: itemId })),
  }),
});
const cell = z.object({ value: z.string() });
const rowsSchema = z.object({
  results: z.object({
    bindings: z.array(
      z.object({
        item: cell,
        itemLabel: cell,
        itemDescription: cell.optional(),
        industryLabel: cell,
        links: cell,
      }),
    ),
  }),
});

const companiesCache = new TtlCache<IndustryCompanies>(HOUR_MS, 100);
const countryCache = new TtlCache<string[]>(24 * HOUR_MS, 250);

export function clearIndustryCache(): void {
  companiesCache.clear();
  countryCache.clear();
}

const parse = <T>(schema: z.ZodType<T>, data: unknown): T => parseReply(PROVIDER, schema, data);

async function callApi<T>(schema: z.ZodType<T>, params: Record<string, string>): Promise<T> {
  const url = new URL(API_URL);
  url.search = new URLSearchParams({ ...params, format: "json", formatversion: "2" }).toString();
  return parse(schema, await fetchJson(url, { provider: PROVIDER }));
}

async function findTerms(term: string) {
  const { search } = await callApi(termSchema, {
    action: "wbsearchentities",
    search: term,
    language: "en",
    uselang: "en",
    type: "item",
    limit: "7",
  });
  return search;
}

function searchItems(query: string, limit: number) {
  return callApi(searchSchema, {
    action: "query",
    list: "search",
    srnamespace: "0",
    srprop: "",
    srlimit: String(limit),
    srsearch: query,
  });
}

async function findCountryIds(countryCode: string): Promise<string[]> {
  const cached = countryCache.get(countryCode);
  if (cached) return cached;
  const { query } = await searchItems(`haswbstatement:P297=${countryCode}`, 3);
  const ids = query.search.map(({ title }) => title);
  countryCache.set(countryCode, ids);
  return ids;
}

/**
 * Lists companies in a country (P17) that Wikidata records under an industry (P452), or under a type
 * of organisation (P31) such as "airline".
 * Uses at most five search requests and one small query, because Wikidata limits requests per minute.
 */
export async function findIndustryCompanies(industry: string, countryCode: string): Promise<IndustryCompanies> {
  if (!/^[A-Z]{2}$/.test(countryCode)) throw new Error("Expected a two-letter country code");
  const key = `${industry.toLowerCase()}|${countryCode}`;
  const cached = companiesCache.get(key);
  if (cached) return cached;

  const base = industry.replace(/\s+(industry|company|companies)$/i, "");
  const industryIds = new Set<string>();
  const typeIds = new Set<string>();
  for (const term of [base, `${base} industry`, `${base} company`]) {
    for (const { id, description } of await findTerms(term)) {
      industryIds.add(id);
      // Without this check, "software" would also return software products.
      if (ORGANISATION_TYPE.test(description ?? "")) typeIds.add(id);
    }
  }
  const countryIds = await findCountryIds(countryCode);

  const result: IndustryCompanies = {
    totalListed: 0,
    companies: [],
    partiallyRanked: false,
    searchUrl: null,
    retrievedAt: new Date().toISOString(),
  };

  if (industryIds.size > 0 && countryIds.length > 0) {
    // Unrelated matches for the term do little harm: companies must list one as their industry or type.
    // P576 is the date an organisation closed, so closed companies are left out.
    const kinds = [...[...industryIds].map((id) => `P452=${id}`), ...[...typeIds].map((id) => `P31=${id}`)];
    const statements = [
      `haswbstatement:${kinds.join("|")}`,
      `haswbstatement:${countryIds.map((id) => `P17=${id}`).join("|")}`,
      "-haswbstatement:P576",
    ].join(" ");
    const { query } = await searchItems(statements, MAX_COMPANIES_CHECKED);
    result.totalListed = query.searchinfo.totalhits;
    result.partiallyRanked = result.totalListed > query.search.length;
    result.searchUrl = `https://www.wikidata.org/w/index.php?${new URLSearchParams({ search: statements, ns0: "1" })}`;
    const companyIds = query.search.map(({ title }) => title);
    if (companyIds.length > 0) result.companies = await describeCompanies(companyIds, [...industryIds]);
  }

  companiesCache.set(key, result);
  return result;
}

/** Every id was checked against /^Q\d+$/, so user text never enters this query. */
async function describeCompanies(companyIds: string[], industryIds: string[]): Promise<IndustryCompany[]> {
  const list = (ids: string[]) => ids.map((id) => `wd:${id}`).join(" ");
  const query = `SELECT ?item ?itemLabel ?itemDescription ?industryLabel ?links WHERE {
  VALUES ?item { ${list(companyIds)} }
  VALUES ?industry { ${list(industryIds)} }
  VALUES ?prop { wdt:P452 wdt:P31 }
  ?item ?prop ?industry ; wikibase:sitelinks ?links .
  SERVICE wikibase:label { bd:serviceParam wikibase:language "en,mul" }
} LIMIT 1000`;
  const data = await fetchJson(new URL(QUERY_URL), {
    provider: PROVIDER,
    init: {
      method: "POST",
      headers: {
        Accept: "application/sparql-results+json",
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: new URLSearchParams({ query }).toString(),
    },
  });

  const companies = new Map<string, IndustryCompany>();
  for (const row of parse(rowsSchema, data).results.bindings) {
    const id = row.item.value.split("/").pop() ?? "";
    const name = cleanText(row.itemLabel.value);
    // A bare "Q123" means there is no English name, which would not help the reader.
    if (!companyIds.includes(id) || !name || /^Q\d+$/.test(name)) continue;
    const company = companies.get(id) ?? {
      id,
      name,
      description: row.itemDescription ? cleanText(row.itemDescription.value) : null,
      matchedIndustries: [],
      linkedPages: Number(row.links.value) || 0,
    };
    const industry = cleanText(row.industryLabel.value);
    if (!company.matchedIndustries.includes(industry)) company.matchedIndustries.push(industry);
    companies.set(id, company);
  }
  return [...companies.values()].sort((a, b) => b.linkedPages - a.linkedPages || a.name.localeCompare(b.name));
}
