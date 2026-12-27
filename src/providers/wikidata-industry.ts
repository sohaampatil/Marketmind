import { z } from "zod";
import { TtlCache } from "../utils/cache";
import { byEntityId, sortedIds } from "../utils/entity-id";
import { describeOperation, fetchJson } from "../utils/http";
import { parseReply } from "../utils/parse-reply";
import { retrievalTime } from "../utils/request-scope";
import { cleanText } from "../utils/validation";
import { ProviderError } from "../utils/errors";
import { fetchDescriptionsFromIndex, fetchTraitsFromIndex, INDEX_ROUTE, SITELINKS } from "./wikidata-search-index";
import { ISO_CODES_BY_ENTITY, ISO_CODES_TAKEN_ON } from "./wikidata-iso-codes";

const PROVIDER = "Wikidata";
const API_URL = "https://www.wikidata.org/w/api.php";
const QUERY_URL = "https://query.wikidata.org/sparql";
// The most that Wikidata returns in one search. Beyond this, the most linked-to entries are kept.
export const MAX_COMPANIES_CHECKED = 500;
// Only the best known of those are described, because describing hundreds is slow.
export const MAX_COMPANIES_DESCRIBED = 100;
const MAX_ROWS = 2000;
const HOUR_MS = 60 * 60 * 1000;
const ORGANISATION_TYPE = /\b(company|companies|business|enterprise|institution|organi[sz]ation|firm|stores?)\b/i;

export interface IndustryCompany {
  id: string;
  name: string;
  description: string | null;
  matchedIndustries: string[];
  /** True if it is the same type of organisation, such as "airline", and not only in the same industry. */
  sharesType: boolean;
  /** Number of linked Wikipedia and sister-site pages: a rough sign of how widely known it is. */
  linkedPages: number;
  /**
   * Only when the search index answered in place of the query service: every country the entry lists, of any rank.
   * The index matches a country filter on an old, lower-ranked country too (Air Algérie's France, which has an end
   * date), so the filter alone does not show where it is based. Left out when the query service answered.
   */
  countriesOfAnyRank?: string[];
}

export type Route = "query_service" | "search_api" | "search_index";

export interface CategoryRoutes {
  /** The search for matching entries: Wikidata's search API, or the query service when the search failed. */
  search: "search_api" | "query_service";
  /** Their descriptions: the query service, or the search index when the query service failed. Null if none were needed. */
  descriptions: "query_service" | "search_index" | null;
}

export interface IndustryCompanies {
  /** How many companies Wikidata lists, which is not how many exist. */
  totalListed: number;
  /** Most widely known first. */
  companies: IndustryCompany[];
  /** True if there were too many to rank, so a well-known company may be missing. */
  partiallyRanked: boolean;
  /**
   * Which route answered each step. The routes can give different data from the same Wikidata entries: the search
   * index keeps statements of every rank, and the query service ranks differently from the search. A change of route
   * is therefore recorded, so that it is not taken for a change in the data. Kept with the result in memory, so a
   * result reused from the cache still says how it was found.
   */
  routes: CategoryRoutes;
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
        prop: cell,
        industry: cell,
        industryLabel: cell,
        links: cell,
        countries: cell.optional(),
      }),
    ),
  }),
});

const companiesCache = new TtlCache<IndustryCompanies>(HOUR_MS, 100, PROVIDER);
const countryCache = new TtlCache<string[]>(24 * HOUR_MS, 250, PROVIDER);
const traitsCache = new TtlCache<Map<string, Traits>>(HOUR_MS, 100, PROVIDER);

export function clearIndustryCache(): void {
  companiesCache.clear();
  countryCache.clear();
  traitsCache.clear();
}

const parse = <T>(schema: z.ZodType<T>, data: unknown, operation?: string): T => parseReply(PROVIDER, schema, data, operation);

type Fallback = { name: string; run: () => Promise<unknown> };

async function callApi<T>(schema: z.ZodType<T>, params: Record<string, string>, fallback?: Fallback): Promise<T> {
  const url = new URL(API_URL);
  url.search = new URLSearchParams({ ...params, format: "json", formatversion: "2" }).toString();
  return parse(schema, await fetchJson(url, { provider: PROVIDER, ...(fallback ? { fallback } : {}) }), describeOperation(url));
}

const sparqlInit = (query: string) => ({
  method: "POST",
  headers: { Accept: "application/sparql-results+json", "Content-Type": "application/x-www-form-urlencoded" },
  body: new URLSearchParams({ query }).toString(),
});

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

/**
 * Lists entries matching a search. Sorting by relevance gave a different set of 500 out of 1,137 matches from one
 * identical request to the next, so the most linked-to entries are asked for, which is the same set every time.
 */
function searchItems(query: string, limit: number, fallback?: Fallback) {
  return callApi(searchSchema, {
    action: "query",
    list: "search",
    srnamespace: "0",
    srprop: "",
    srlimit: String(limit),
    srsort: "incoming_links_desc",
    srsearch: query,
  }, fallback);
}

/**
 * The entries with a country code, from MarketMind's dated copy of Wikidata's list (wikidata-iso-codes.ts). It stands in
 * for the search when the search fails; an unknown code gives nothing, never a guess.
 */
export function countryIdsFromCopy(countryCode: string) {
  const ids = Object.entries(ISO_CODES_BY_ENTITY).filter(([, code]) => code === countryCode).map(([id]) => id);
  return { query: { searchinfo: { totalhits: ids.length }, search: sortedIds(ids).slice(0, 3).map((title) => ({ title })) } };
}

/** The most rows the category fallback reads. A longer list cannot be counted, so the fallback then fails rather than guess a total. */
const MAX_CATEGORY_ROWS = 10_000;

/**
 * The category search, through the query service instead of the search servers: the entries with one of the
 * industries (P452) or types (P31), in one of the countries, not closed and not owned by an excluded company, most
 * Wikipedia pages first. It returns the search's reply shape, with the exact number of matches.
 */
export function categoryQuery(filter: { industryIds: string[]; typeIds: string[]; countryIds: string[]; excludeIds: string[] }): string {
  const list = (ids: string[]) => ids.map((id) => `wd:${id}`).join(" ");
  // A flat pattern, one union branch per property: a nested query with a variable property took over 40 seconds on
  // 20 December 2026, where this form took 3 to 16 (benchmark/investigation/fallback-agreement-live.json).
  const kinds = [
    ...(filter.industryIds.length > 0 ? [`{ VALUES ?industry { ${list(filter.industryIds)} } ?item wdt:P452 ?industry }`] : []),
    ...(filter.typeIds.length > 0 ? [`{ VALUES ?type { ${list(filter.typeIds)} } ?item wdt:P31 ?type }`] : []),
  ].join(" UNION ");
  return `SELECT DISTINCT ?item ?links WHERE {
  ${kinds}
  ${filter.countryIds.length > 0 ? `VALUES ?country { ${list(filter.countryIds)} } ?item wdt:P17 ?country .` : ""}
  ?item wikibase:sitelinks ?links .
  FILTER NOT EXISTS { ?item wdt:P576 ?closed }
  ${filter.excludeIds.length > 0 ? `FILTER NOT EXISTS { VALUES ?owner { ${list(filter.excludeIds)} } ?item wdt:P749|wdt:P127 ?owner }` : ""}
} ORDER BY DESC(?links) ?item LIMIT ${MAX_CATEGORY_ROWS}`;
}

const categorySchema = z.object({ results: z.object({ bindings: z.array(z.object({ item: cell })) }) });

async function searchByQuery(filter: Parameters<typeof categoryQuery>[0]) {
  const operation = "category search (SPARQL)";
  const data = await fetchJson(new URL(QUERY_URL), { provider: PROVIDER, operation, maxBytes: 3_000_000, init: sparqlInit(categoryQuery(filter)) });
  const ids = parse(categorySchema, data, operation).results.bindings.map(({ item }) => item.value.split("/").pop() ?? "").filter((id) => /^Q\d+$/.test(id));
  if (ids.length >= MAX_CATEGORY_ROWS) throw new ProviderError(PROVIDER, "too_large", "Wikidata lists too many companies in this category to count them.");
  return { query: { searchinfo: { totalhits: ids.length }, search: ids.slice(0, MAX_COMPANIES_CHECKED).map((title) => ({ title })) } };
}

export async function findCountryIds(countryCode: string): Promise<string[]> {
  const cached = countryCache.get(countryCode);
  if (cached) return cached;
  const { query } = await searchItems(`haswbstatement:P297=${countryCode}`, 3, {
    name: `MarketMind's copy of Wikidata's country codes (taken ${ISO_CODES_TAKEN_ON})`,
    run: async () => {
      const copy = countryIdsFromCopy(countryCode);
      if (copy.query.search.length === 0) throw new ProviderError(PROVIDER, "not_found", "The country code is not in MarketMind's copy.");
      return copy;
    },
  });
  const ids = query.search.map(({ title }) => title);
  countryCache.set(countryCode, ids);
  return ids;
}

/** Finds the Wikidata entries for an industry name. Uses three search requests. */
export async function findIndustryIds(industry: string): Promise<{ industryIds: string[]; typeIds: string[] }> {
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
  return { industryIds: [...industryIds], typeIds: [...typeIds] };
}

export interface CompanyFilter {
  industryIds: string[];
  typeIds: string[];
  /** Leave empty to search every country. */
  countryIds: string[];
  /** Leave out these companies, and any that they own. */
  excludeIds?: string[];
}

/** Lists companies matching any of the industries or types. Uses one search request and one small query. */
export async function searchCompanies(filter: CompanyFilter): Promise<IndustryCompanies> {
  // The same ids in another order would be another search, and another entry in the cache.
  const industryIds = sortedIds(filter.industryIds);
  const typeIds = sortedIds(filter.typeIds);
  const countryIds = sortedIds(filter.countryIds);
  const excludeIds = sortedIds(filter.excludeIds ?? []);
  const result: IndustryCompanies = {
    totalListed: 0,
    companies: [],
    partiallyRanked: false,
    routes: { search: "search_api", descriptions: null },
    searchUrl: null,
    retrievedAt: retrievalTime(PROVIDER) ?? new Date().toISOString(),
  };
  const kinds = [...industryIds.map((id) => `P452=${id}`), ...typeIds.map((id) => `P31=${id}`)];
  if (kinds.length === 0) return result;

  // P576 is the date an organisation closed, P749 its parent and P127 its owner.
  const statements = [
    `haswbstatement:${kinds.join("|")}`,
    ...(countryIds.length > 0 ? [`haswbstatement:${countryIds.map((id) => `P17=${id}`).join("|")}`] : []),
    "-haswbstatement:P576",
    ...(excludeIds.length > 0
      ? [`-haswbstatement:${excludeIds.flatMap((id) => [`P749=${id}`, `P127=${id}`]).join("|")}`]
      : []),
  ].join(" ");
  const cached = companiesCache.get(statements);
  if (cached) return cached;
  let searchRoute: CategoryRoutes["search"] = "search_api";
  const { query } = await searchItems(statements, MAX_COMPANIES_CHECKED, {
    name: "Wikidata query service (query.wikidata.org; ordered by number of Wikipedia pages)",
    run: () => {
      searchRoute = "query_service";
      return searchByQuery({ industryIds, typeIds, countryIds, excludeIds });
    },
  });
  result.routes = { search: searchRoute, descriptions: null };
  const companyIds = query.search.map(({ title }) => title).filter((id) => !excludeIds.includes(id));
  const excluded = query.search.length - companyIds.length;
  result.totalListed = query.searchinfo.totalhits - excluded;
  result.searchUrl = `https://www.wikidata.org/w/index.php?${new URLSearchParams({ search: statements, ns0: "1" })}`;
  if (companyIds.length > 0) {
    const described = await describeCompanies(companyIds, { industryIds, typeIds, countryIds });
    result.companies = described.companies;
    result.routes = { search: searchRoute, descriptions: described.route };
    result.partiallyRanked = described.truncated || result.totalListed > companyIds.length;
  }
  companiesCache.set(statements, result);
  return result;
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

  const { industryIds, typeIds } = await findIndustryIds(industry);
  const countryIds = await findCountryIds(countryCode);
  // An unknown country must not turn into a worldwide search.
  const result = await searchCompanies(
    countryIds.length > 0 ? { industryIds, typeIds, countryIds } : { industryIds: [], typeIds: [], countryIds: [] },
  );

  companiesCache.set(key, result);
  return result;
}

/** Every id was checked against /^Q\d+$/, so user text never enters this query. */
async function describeCompanies(companyIds: string[], { industryIds, typeIds, countryIds }: CompanyFilter) {
  const list = (ids: string[]) => ids.map((id) => `wd:${id}`).join(" ");
  // The search matches any listed country. "wdt:" keeps only the main ones, where Wikidata marks them.
  const inCountry =
    countryIds.length > 0 ? `FILTER EXISTS { VALUES ?country { ${list(countryIds)} } ?item wdt:P17 ?country . }` : "";
  const query = `SELECT ?item ?itemLabel ?itemDescription ?prop ?industry ?industryLabel ?links WHERE {
  {
    SELECT ?item ?links WHERE {
      VALUES ?item { ${list(sortedIds(companyIds))} }
      ?item wikibase:sitelinks ?links .
      ${inCountry}
    } ORDER BY DESC(?links) ?item LIMIT ${MAX_COMPANIES_DESCRIBED}
  }
  VALUES ?industry { ${list([...new Set([...industryIds, ...typeIds])])} }
  VALUES ?prop { wdt:P452 wdt:P31 }
  ?item ?prop ?industry .
  SERVICE wikibase:label { bd:serviceParam wikibase:language "en,mul" }
} LIMIT ${MAX_ROWS}`;
  let route: "query_service" | "search_index" = "query_service";
  const data = await fetchJson(new URL(QUERY_URL), {
    provider: PROVIDER,
    operation: "company descriptions (SPARQL)",
    fallback: {
      name: INDEX_ROUTE,
      run: () => {
        route = "search_index";
        return fetchDescriptionsFromIndex(companyIds, { industryIds, typeIds, countryIds });
      },
    },
    init: sparqlInit(query),
  });
  // The fallback reads only the first 150 entries, so a longer list is then only partly ranked.
  const checked = (data as { checked?: unknown }).checked;
  const readAll = typeof checked !== "number" || checked >= companyIds.length;

  const rows = parse(rowsSchema, data, "company descriptions (SPARQL)").results.bindings;
  const wanted = new Set(companyIds);
  const companies = new Map<string, IndustryCompany>();
  for (const row of rows) {
    const id = row.item.value.split("/").pop() ?? "";
    const name = cleanText(row.itemLabel.value);
    // A bare "Q123" means there is no English name, which would not help the reader.
    if (!wanted.has(id) || !name || /^Q\d+$/.test(name)) continue;
    const company = companies.get(id) ?? {
      id,
      name,
      description: row.itemDescription ? cleanText(row.itemDescription.value) : null,
      matchedIndustries: [],
      sharesType: false,
      linkedPages: Number(row.links.value) || 0,
      ...(row.countries ? { countriesOfAnyRank: row.countries.value.split(" ").filter(Boolean).sort(byEntityId) } : {}),
    };
    const industry = cleanText(row.industryLabel.value);
    if (!company.matchedIndustries.includes(industry)) company.matchedIndustries.push(industry);
    const industryId = row.industry.value.split("/").pop() ?? "";
    if (row.prop.value.endsWith("/P31") && typeIds.includes(industryId)) company.sharesType = true;
    companies.set(id, company);
  }
  for (const company of companies.values()) company.matchedIndustries.sort();
  return {
    companies: [...companies.values()].sort((a, b) => b.linkedPages - a.linkedPages || a.name.localeCompare(b.name) || byEntityId(a.id, b.id)),
    truncated: rows.length >= MAX_ROWS || !readAll,
    route,
  };
}

/** The few facts needed to tell whether an entry is a company, and what it has in common with another. */
export interface Traits {
  typeIds: string[];
  typeLabels: string[];
  industryIds: string[];
  countryIds: string[];
  ownerIds: string[];
  /** True if it has a legal form or a stock exchange listing. */
  isRegistered: boolean;
  isClosed: boolean;
  /** How many Wikimedia pages link to the entry (its site links): a rough sign of how widely known it is. */
  linkedPages: number;
}

const traitsSchema = z.object({
  results: z.object({ bindings: z.array(z.object({ item: cell, prop: cell, ids: cell, labels: cell.optional() })) }),
});

/** Which route gave each traits map: kept with the map itself, so a map reused from the cache still says it. */
const traitsRoutes = new WeakMap<Map<string, Traits>, "query_service" | "search_index">();

/**
 * Which route gave these traits. The search index keeps countries and owners of every rank, ended ones included, so
 * the caller checks such countries again before using them for a region.
 */
export const traitsRoute = (traits: Map<string, Traits>): "query_service" | "search_index" => traitsRoutes.get(traits) ?? "query_service";

/** Groups the facts into one row per entry and property, which keeps the reply small. */
export async function getTraits(ids: string[]): Promise<Map<string, Traits>> {
  const wanted = sortedIds(ids.filter((id) => /^Q\d+$/.test(id)));
  const key = wanted.join();
  const cached = traitsCache.get(key);
  if (cached) return cached;
  const traits = new Map<string, Traits>();
  if (wanted.length === 0) return traits;

  // The site-link count comes as one more row per entry, with the count where the ids would be.
  const query = `SELECT ?item ?prop (GROUP_CONCAT(DISTINCT IF(isLiteral(?value), STR(?value), STRAFTER(STR(?value), "/entity/")); separator=" ") AS ?ids)
  (GROUP_CONCAT(DISTINCT ?label; separator="|") AS ?labels) WHERE {
  VALUES ?item { ${wanted.map((id) => `wd:${id}`).join(" ")} }
  {
    VALUES ?prop { wdt:P31 wdt:P452 wdt:P17 wdt:P749 wdt:P127 wdt:P1454 wdt:P414 wdt:P576 }
    ?item ?prop ?value .
    OPTIONAL { FILTER(?prop = wdt:P31) ?value rdfs:label ?label . FILTER(LANG(?label) IN ("en", "mul")) }
  } UNION {
    ?item wikibase:sitelinks ?value . BIND(<${SITELINKS}> AS ?prop)
  }
} GROUP BY ?item ?prop`;
  let route: "query_service" | "search_index" = "query_service";
  const data = await fetchJson(new URL(QUERY_URL), {
    provider: PROVIDER,
    operation: "company traits (SPARQL)",
    fallback: {
      name: INDEX_ROUTE,
      run: () => {
        route = "search_index";
        return fetchTraitsFromIndex(wanted);
      },
    },
    init: sparqlInit(query),
  });
  traitsRoutes.set(traits, route);
  for (const row of parse(traitsSchema, data, "company traits (SPARQL)").results.bindings) {
    const id = row.item.value.split("/").pop() ?? "";
    const entry = traits.get(id) ?? {
      typeIds: [], typeLabels: [], industryIds: [], countryIds: [], ownerIds: [], isRegistered: false, isClosed: false, linkedPages: 0,
    };
    traits.set(id, entry);
    // Values joined by Wikidata come in no fixed order.
    if (row.prop.value === SITELINKS) {
      entry.linkedPages = Number(row.ids.value) || 0;
      continue;
    }
    const values = row.ids.value.split(" ").filter(Boolean).sort(byEntityId);
    switch (row.prop.value.split("/").pop()) {
      case "P31":
        entry.typeIds = values;
        entry.typeLabels = (row.labels?.value ?? "").split("|").filter(Boolean).sort();
        break;
      case "P452":
        entry.industryIds = values;
        break;
      case "P17":
        entry.countryIds = values;
        break;
      case "P749":
      case "P127":
        entry.ownerIds.push(...values);
        break;
      case "P576":
        entry.isClosed = true;
        break;
      default:
        entry.isRegistered = true;
    }
  }
  for (const entry of traits.values()) entry.ownerIds = sortedIds(entry.ownerIds);
  traitsCache.set(key, traits);
  return traits;
}
