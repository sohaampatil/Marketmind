import { z } from "zod";
import { TtlCache } from "../utils/cache";
import { fetchJson } from "../utils/http";
import { parseReply } from "../utils/parse-reply";
import { cleanText } from "../utils/validation";

const PROVIDER = "Wikidata";
const SEARCH_URL = "https://www.wikidata.org/w/api.php";
const QUERY_URL = "https://query.wikidata.org/sparql";
const MAX_CANDIDATES = 10;
const MAX_ROWS = 1000;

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
    }),
  ),
});

const cell = z.object({ value: z.string() });
const factsSchema = z.object({
  results: z.object({
    bindings: z.array(
      z.object({ item: cell, prop: cell, value: cell, valueLabel: cell, iso: cell.optional() }),
    ),
  }),
});

const cache = new TtlCache<WikidataSearch>(60 * 60 * 1000, 200);

export function clearWikidataCache(): void {
  cache.clear();
}

const parse = <T>(schema: z.ZodType<T>, data: unknown): T => parseReply(PROVIDER, schema, data);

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

  const { search } = parse(searchSchema, await fetchJson(searchUrl, { provider: PROVIDER }));
  const entities = new Map<string, WikidataEntity>();
  for (const { id, label, description } of search) {
    entities.set(id, {
      id,
      name: cleanText(label ?? id),
      description: description ? cleanText(description) : null,
      facts: {},
      links: {},
      countryCodes: [],
    });
  }

  let truncated = false;
  if (entities.size > 0) {
    const rows = await fetchFacts([...entities.keys()]);
    truncated = rows.length >= MAX_ROWS;
    for (const row of rows) addFact(entities, row);
  }

  const result = { entities: [...entities.values()], retrievedAt: new Date().toISOString(), truncated };
  cache.set(key, result);
  return result;
}

/** Adds facts to entries found another way, such as through an industry search. */
export async function loadFacts(entries: Pick<WikidataEntity, "id" | "name" | "description">[]): Promise<WikidataEntity[]> {
  const entities = new Map(
    entries.map((entry): [string, WikidataEntity] => [entry.id, { ...entry, facts: {}, links: {}, countryCodes: [] }]),
  );
  if (entities.size > 0) for (const row of await fetchFacts([...entities.keys()])) addFact(entities, row);
  return [...entities.values()];
}

/** The ids were already checked against /^Q\d+$/, so user text never enters this query. */
async function fetchFacts(ids: string[]) {
  const query = `SELECT ?item ?prop ?value ?valueLabel ?iso WHERE {
  VALUES ?item { ${ids.map((id) => `wd:${id}`).join(" ")} }
  VALUES ?prop { ${Object.keys(PROPERTIES).map((id) => `wdt:${id}`).join(" ")} }
  ?item ?prop ?value .
  OPTIONAL { ?value wdt:P297 ?iso }
  SERVICE wikibase:label { bd:serviceParam wikibase:language "en,mul" }
} LIMIT ${MAX_ROWS}`;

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
  return parse(factsSchema, data).results.bindings;
}

type FactRow = z.infer<typeof factsSchema>["results"]["bindings"][number];

function addFact(entities: Map<string, WikidataEntity>, row: FactRow): void {
  const entity = entities.get(row.item.value.split("/").pop() ?? "");
  const propertyId = row.prop.value.split("/").pop() ?? "";
  if (!entity || !Object.hasOwn(PROPERTIES, propertyId)) return;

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
  if (fact === "countries" && row.iso && !entity.countryCodes.includes(row.iso.value)) {
    entity.countryCodes.push(row.iso.value);
  }
}
