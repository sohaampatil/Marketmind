import { z } from "zod";
import { TtlCache } from "../utils/cache";
import { commonName } from "../utils/company-name";
import { sortedIds } from "../utils/entity-id";
import { fetchJson } from "../utils/http";
import { parseReply } from "../utils/parse-reply";
import { retrievalTime } from "../utils/request-scope";
import { cleanText } from "../utils/validation";
import { ProviderError } from "../utils/errors";
import { fetchDetailsFromEntities, fetchFactsFromEntities } from "./wikidata-entities";
import { checkLiveIsoCode, CORRECTIONS_KEY, CORRECTIONS_TTL_S, isoCorrections } from "./wikidata-iso-codes";
import { keepValue } from "../utils/store";
import { findBusinessArticles } from "./wikipedia";

const PROVIDER = "Wikidata";
const SEARCH_URL = "https://www.wikidata.org/w/api.php";
const QUERY_URL = "https://query.wikidata.org/sparql";
const MAX_CANDIDATES = 10;
const MAX_ROWS = 1000;
const EXACT_NAME_BOOST = 10;

/** Wikidata gives every type of fact a "P" number. These are the ones we ask for. */
const PROPERTIES = {
  P31: "types",
  P856: "websites",
  P452: "industries",
  P159: "headquarters",
  P17: "countries",
  P571: "founded",
  P576: "dissolved",
  P1454: "legal_forms",
  P414: "stock_exchanges",
  P749: "parent_organisations",
  P127: "owners",
  P355: "subsidiaries",
  P1056: "products",
  P5531: "sec_cik",
  P1278: "lei",
} as const;

type PropertyId = keyof typeof PROPERTIES;
export type FactName = (typeof PROPERTIES)[PropertyId];

export interface WikidataEntity {
  id: string;
  name: string;
  description: string | null;
  facts: Partial<Record<FactName, string[]>>;
  /** The same facts as `facts`, for values that have their own Wikidata entry. */
  links: Partial<Record<FactName, { id: string; label: string }[]>>;
  /** Two-letter codes for the countries listed in `facts.countries`. */
  countryCodes: string[];
  /** Number of linked Wikipedia and sister-site pages: a rough sign of how widely known it is. */
  linkedPages: number;
  /** Another name for it that the search matched, such as UPS for United Parcel Service. */
  alias?: string;
  /**
   * The share (P1107, 0 to 1) recorded on an owner (P127) or subsidiary (P355) statement, by the linked entry's id.
   * Only statements that give a share are here: an id that is missing means Wikidata does not say how much is held.
   */
  shares?: Partial<Record<"owners" | "subsidiaries", Record<string, number[]>>>;
}

export const COMPANY_TYPE =
  /\b(company|enterprise|corporation|conglomerate|airline|manufacturer|retailer|subsidiary|startup|firm|bank)\b|^business$|\b(store|shop|retail|restaurant|supermarket|grocery|hotel|coffeehouse) chain\b|\bchain stores?\b/i;

/** Wikidata also covers prizes, places and people, so keep only entries with signs of being a company. */
export function looksLikeCompany({ facts }: WikidataEntity): boolean {
  return Boolean(
    facts.legal_forms ||
      facts.stock_exchanges ||
      facts.sec_cik ||
      facts.lei ||
      facts.types?.some((type) => COMPANY_TYPE.test(type)),
  );
}

export interface WikidataSearch {
  entities: WikidataEntity[];
  retrievedAt: string;
  /** True if Wikidata had more facts than we asked for, so some may be missing. */
  truncated: boolean;
}

const searchSchema = z.object({
  search: z.array(
    z.object({
      id: z.string().regex(/^Q\d+$/),
      label: z.string().optional(),
      description: z.string().optional(),
      match: z.object({ type: z.string(), text: z.string().optional() }).optional(),
    }),
  ),
});

const cell = z.object({ value: z.string() });
const factsSchema = z.object({
  results: z.object({
    bindings: z.array(
      z.object({ item: cell, prop: cell, value: cell, valueLabel: cell, iso: cell.optional(), pages: cell.optional(), share: cell.optional(), shareUnit: cell.optional() }),
    ),
  }),
});

const cache = new TtlCache<WikidataSearch>(60 * 60 * 1000, 200, PROVIDER);
const factsCache = new TtlCache<WikidataEntity[]>(60 * 60 * 1000, 100, PROVIDER);
const detailsCache = new TtlCache<CompanyDetails>(60 * 60 * 1000, 200, PROVIDER);

export function clearWikidataCache(): void {
  cache.clear();
  factsCache.clear();
  detailsCache.clear();
}

/** Finds entries matching a name, then collects the main business facts for each one. */
export async function searchWikidata(name: string): Promise<WikidataSearch> {
  const key = name.toLowerCase();
  const cached = cache.get(key);
  if (cached) return cached;

  const searchUrl = new URL(SEARCH_URL);
  searchUrl.search = new URLSearchParams({
    action: "wbsearchentities",
    search: name,
    language: "en",
    uselang: "en",
    type: "item",
    limit: String(MAX_CANDIDATES),
    format: "json",
    formatversion: "2",
  }).toString();

  // If Wikidata's name search fails, Wikipedia's article search can still find the company's Wikidata id, from the
  // link that each article keeps to its Wikidata entry. It finds only articles about businesses with the same name, so
  // a person or place of that name is missed; finding nothing proves nothing, so that counts as a failure.
  const fallback = {
    name: "Wikipedia article search (en.wikipedia.org), which links each article to its Wikidata entry",
    run: async () => {
      const articles = await findBusinessArticles(name);
      if (articles.length === 0) throw new ProviderError(PROVIDER, "unavailable", "Wikipedia's search found no business with this name either.");
      return { search: articles.map(({ id, name: title, description }) => ({ id, label: title, ...(description ? { description } : {}) })) };
    },
  };
  const { search } = parseReply(PROVIDER, searchSchema, await fetchJson(searchUrl, { provider: PROVIDER, fallback }), "name search");
  const entities = new Map<string, WikidataEntity>();
  for (const { id, label, description, match } of search) {
    entities.set(id, {
      id,
      name: cleanText(label ?? id),
      description: description ? cleanText(description) : null,
      facts: {},
      links: {},
      countryCodes: [],
      linkedPages: 0,
      ...(match?.type === "alias" && match.text ? { alias: match.text } : {}),
    });
  }

  let truncated = false;
  if (entities.size > 0) {
    const rows = await fetchFacts([...entities.keys()]);
    truncated = rows.length >= MAX_ROWS;
    for (const row of rows) addFact(entities, row);
  }

  // Wikidata's name search returns only ten entries. For "Zara" they are a first name, a city and an actress,
  // and the retailer is not among them. Wikipedia's search is then asked as well.
  // If Wikidata has nothing at all by that name, Wikipedia has no article for it either.
  const isBusinessCalled = (entity: WikidataEntity) => looksLikeCompany(entity) && commonName(entity.name) === commonName(name);
  if (entities.size > 0 && ![...entities.values()].some(isBusinessCalled)) {
    // A second search that fails only loses this extra chance, so the first result still stands.
    const extra = (await findBusinessArticles(name).catch(() => [])).filter(({ id }) => !entities.has(id)).slice(0, 3);
    if (extra.length > 0) {
      for (const { id, name: title, description } of extra) {
        entities.set(id, { id, name: title, description, facts: {}, links: {}, countryCodes: [], linkedPages: 0 });
      }
      const rows = await fetchFacts(extra.map(({ id }) => id)).catch(() => []);
      truncated ||= rows.length >= MAX_ROWS;
      for (const row of rows) addFact(entities, row);
    }
  }

  // Wikidata's own order is not by importance: "Dell" returns Dell Publishing before Dell Inc.
  // An exact name counts for a lot, but not enough to put a tiny company above a famous one.
  // "Zoom" means Zoom Communications as much as it means Zoom Corporation.
  const score = (entity: WikidataEntity) =>
    (entity.linkedPages + 1) * (commonName(entity.name) === commonName(name) ? EXACT_NAME_BOOST : 1);
  const ordered = [...entities.values()].sort((a, b) => score(b) - score(a));

  const result = { entities: ordered, retrievedAt: retrievalTime(PROVIDER) ?? new Date().toISOString(), truncated };
  cache.set(key, result);
  return result;
}

/** Adds facts to entries found another way, such as through an industry search. */
export async function loadFacts(entries: Pick<WikidataEntity, "id" | "name" | "description">[]): Promise<WikidataEntity[]> {
  const key = entries.map(({ id }) => id).join();
  const cached = factsCache.get(key);
  if (cached) return cached;
  const entities = new Map(
    entries.map((entry): [string, WikidataEntity] => [entry.id, { ...entry, facts: {}, links: {}, countryCodes: [], linkedPages: 0 }]),
  );
  if (entities.size > 0) for (const row of await fetchFacts([...entities.keys()])) addFact(entities, row);
  const loaded = [...entities.values()];
  factsCache.set(key, loaded);
  return loaded;
}

/** Leaves out facts that Wikidata marks as over (P582), such as a past stock exchange listing. */
const NOT_ENDED = "FILTER NOT EXISTS { ?statement pq:P582 ?end . FILTER(?end < NOW()) }";

/** The facts query for some entries. The ids were already checked against /^Q\d+$/, so user text never enters it. */
export const factsQuery = (ids: string[]) => `SELECT ?item ?prop ?value ?valueLabel ?iso ?pages ?share ?shareUnit WHERE {
  VALUES ?item { ${sortedIds(ids).map((id) => `wd:${id}`).join(" ")} }
  VALUES ?property { ${Object.keys(PROPERTIES).map((id) => `wd:${id}`).join(" ")} }
  ?property wikibase:directClaim ?prop ; wikibase:claim ?claim ; wikibase:statementProperty ?main .
  ?item ?claim ?statement ; wikibase:sitelinks ?pages .
  ?statement ?main ?value ; a wikibase:BestRank .
  ${NOT_ENDED}
  OPTIONAL { ?value wdt:P297 ?iso }
  OPTIONAL { FILTER(?prop IN (wdt:P127, wdt:P355)) ?statement pqv:P1107 [ wikibase:quantityAmount ?share ; wikibase:quantityUnit ?shareUnit ] }
  SERVICE wikibase:label { bd:serviceParam wikibase:language "en,mul" }
} LIMIT ${MAX_ROWS}`;

/** The property ids that the facts query asks for, so the entity-API route can ask for the same. */
export const FACT_PROPERTIES = Object.keys(PROPERTIES);

async function fetchFacts(ids: string[]): Promise<FactRow[]> {
  const query = factsQuery(ids);
  // If the query service fails, the same facts are fetched from Wikidata's entity API, and the answer lists the
  // query as recovered. Only if that fails too is a stored copy up to 7 days old used, labelled stale.
  let viaFallback = false;
  const fallback = { name: "Wikidata entity API (www.wikidata.org)", run: () => ((viaFallback = true), fetchFactsFromEntities(ids, FACT_PROPERTIES)) };
  const rows = (await runQuery(factsSchema, query, "company facts (SPARQL)", fallback)).sort(byFact);
  if (!viaFallback) checkIsoCodes(rows);
  return rows;
}

/** Checks the country codes the query gave against MarketMind's copy, and keeps any difference for the fallback. */
function checkIsoCodes(rows: FactRow[]): void {
  const seen = new Map<string, string | null>();
  for (const row of rows) {
    const id = row.value.value.match(/\/entity\/(Q\d+)$/)?.[1];
    if (id && (row.iso || !seen.has(id))) seen.set(id, row.iso?.value ?? seen.get(id) ?? null);
  }
  let changed = false;
  for (const [id, code] of seen) changed = checkLiveIsoCode(id, code) || changed;
  if (changed) keepValue(CORRECTIONS_KEY, Object.fromEntries(isoCorrections()), CORRECTIONS_TTL_S);
}

/**
 * Wikidata returns rows in a different order each time, and the order decides which website or founding date comes
 * first. Sorting by company, property and value makes the same data give the same answer every time.
 */
function byFact(a: FactRow, b: FactRow): number {
  const id = (cell: { value: string }) => cell.value.split("/").pop() ?? "";
  const number = (text: string) => (/^[PQ]\d+$/.test(text) ? Number(text.slice(1)) : Number.NaN);
  const compare = (x: string, y: string) => {
    const [nx, ny] = [number(x), number(y)];
    return Number.isNaN(nx) || Number.isNaN(ny) ? x.localeCompare(y) : nx - ny;
  };
  return compare(id(a.item), id(b.item)) || compare(id(a.prop), id(b.prop)) || compare(id(a.value), id(b.value)) || a.valueLabel.value.localeCompare(b.valueLabel.value);
}

async function runQuery<T>(
  schema: z.ZodType<{ results: { bindings: T[] } }>,
  query: string,
  operation: string,
  fallback?: { name: string; run: () => Promise<unknown> },
): Promise<T[]> {
  const data = await fetchJson(new URL(QUERY_URL), {
    provider: PROVIDER,
    operation,
    ...(fallback ? { fallback } : {}),
    init: {
      method: "POST",
      headers: {
        Accept: "application/sparql-results+json",
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: new URLSearchParams({ query }).toString(),
    },
  });
  return parseReply(PROVIDER, schema, data, operation).results.bindings;
}

export interface DatedFigure {
  value: number;
  /** The currency for revenue, or null for a plain count. */
  unit: string | null;
  /** The year the figure is for, or null if Wikidata does not say. */
  year: number | null;
}

export interface CompanyDetails {
  operatingAreas: string[];
  employees: DatedFigure | null;
  revenue: DatedFigure | null;
  retrievedAt: string;
}

const detailsSchema = z.object({
  results: z.object({
    bindings: z.array(
      z.object({
        kind: cell,
        value: cell,
        valueLabel: cell,
        unitLabel: cell.optional(),
        date: cell.optional(),
      }),
    ),
  }),
});

/** Collects facts for one company that need more care, such as figures that change every year. */
export async function getCompanyDetails(id: string): Promise<CompanyDetails> {
  if (!/^Q\d+$/.test(id)) throw new Error("Expected a Wikidata id");
  const cached = detailsCache.get(id);
  if (cached) return cached;

  // P2541 is operating area, P1128 is employees, P2139 is total revenue and P585 is the date of a figure.
  const figure = (kind: string, property: string) => `{
    BIND("${kind}" AS ?kind)
    wd:${id} p:${property} ?statement .
    ?statement ps:${property} ?value ; wikibase:rank ?rank ; psv:${property}/wikibase:quantityUnit ?unit .
    FILTER(?rank != wikibase:DeprecatedRank)
    OPTIONAL { ?statement pq:P585 ?date }
  }`;
  const rows = await runQuery(
    detailsSchema,
    `SELECT ?kind ?value ?valueLabel ?unitLabel ?date WHERE {
  {
    BIND("area" AS ?kind)
    wd:${id} p:P2541 ?statement .
    ?statement ps:P2541 ?value ; a wikibase:BestRank .
    ${NOT_ENDED}
  }
  UNION ${figure("employees", "P1128")}
  UNION ${figure("revenue", "P2139")}
  SERVICE wikibase:label { bd:serviceParam wikibase:language "en,mul" }
} LIMIT ${MAX_ROWS}`,
    "company details (SPARQL)",
    { name: "Wikidata entity API (www.wikidata.org)", run: () => fetchDetailsFromEntities(id) },
  );

  const latest = (kind: string): DatedFigure | null => {
    const figures = rows
      .filter((row) => row.kind.value === kind && Number.isFinite(Number(row.value.value)))
      .map((row): DatedFigure => {
        const unit = cleanText(row.unitLabel?.value ?? "");
        const year = row.date?.value.match(/^\d{4}/)?.[0];
        return {
          value: Number(row.value.value),
          // Wikidata uses the entry "1" as the unit of a plain count.
          unit: unit && unit !== "1" && !/^Q\d+$/.test(unit) ? unit : null,
          year: year ? Number(year) : null,
        };
      });
    return figures.sort((a, b) => (b.year ?? 0) - (a.year ?? 0))[0] ?? null;
  };
  const areas = rows
    .filter((row) => row.kind.value === "area")
    .map((row) => cleanText(row.valueLabel.value))
    .filter((area) => area && !/^Q\d+$/.test(area));

  const details: CompanyDetails = {
    operatingAreas: [...new Set(areas)],
    employees: latest("employees"),
    revenue: latest("revenue"),
    retrievedAt: retrievalTime(PROVIDER) ?? new Date().toISOString(),
  };
  detailsCache.set(id, details);
  return details;
}

type FactRow = z.infer<typeof factsSchema>["results"]["bindings"][number];

function addFact(entities: Map<string, WikidataEntity>, row: FactRow): void {
  const entity = entities.get(row.item.value.split("/").pop() ?? "");
  const propertyId = row.prop.value.split("/").pop() ?? "";
  if (!entity || !Object.hasOwn(PROPERTIES, propertyId)) return;

  entity.linkedPages = Number(row.pages?.value) || 0;
  const fact = PROPERTIES[propertyId as PropertyId];
  const value = cleanText(row.valueLabel.value);
  // A bare "Q123" means there is no English name, which would not help the reader.
  if (!value || /^Q\d+$/.test(value)) return;

  const values = (entity.facts[fact] ??= []);
  if (!values.includes(value)) values.push(value);
  const linkedId = row.value.value.match(/\/entity\/(Q\d+)$/)?.[1];
  if (linkedId) {
    const links = (entity.links[fact] ??= []);
    if (!links.some(({ id }) => id === linkedId)) links.push({ id: linkedId, label: value });
  }
  // How much of it is held: 20% is a shareholding, not ownership, so the share is kept with the link. Wikidata records
  // it as a fraction (0.20, unit "one") or in percent (4.94, unit Q11229). A share in any other unit, or outside 0 to
  // 100%, is not used: the link then counts as having no share stated.
  const amount = row.share ? Number(row.share.value) : Number.NaN;
  const unit = row.shareUnit?.value.split("/").pop();
  // Rounded, so that 4.94% is 0.0494 and not 0.049400000000000006.
  const share = Math.round((unit === "Q11229" ? amount / 100 : unit === "Q199" ? amount : Number.NaN) * 1e6) / 1e6;
  if (linkedId && (fact === "owners" || fact === "subsidiaries") && Number.isFinite(share) && share >= 0 && share <= 1) {
    const byId = ((entity.shares ??= {})[fact] ??= {});
    const held = (byId[linkedId] ??= []);
    if (!held.includes(share)) held.push(share);
  }
  if (fact === "countries" && row.iso && !entity.countryCodes.includes(row.iso.value)) {
    entity.countryCodes.push(row.iso.value);
  }
}
