import { z } from "zod";
import { sortedIds } from "../utils/entity-id";
import { ProviderError } from "../utils/errors";
import { fetchJson } from "../utils/http";
import { parseReply } from "../utils/parse-reply";
import { fetchNames, type Names } from "./wikidata-entities";

/**
 * A second route to the traits and category descriptions that the Wikidata query service gives, through the statement
 * index that Wikidata's own search keeps for every entry (the "cirrusdoc" of www.wikidata.org). It runs on Wikidata's
 * search servers, not on the query service, so it keeps working when the query service does not.
 *
 * The index holds the same Wikidata statements, with one difference that the answer states: it keeps statements of
 * every rank, while the query reads only the best-ranked ones ("wdt:"). An entry with an old, lower-ranked country can
 * therefore match a country filter here that the query would not. Nothing is added that Wikidata did not return.
 */

const PROVIDER = "Wikidata";
const API_URL = "https://www.wikidata.org/w/api.php";
const ENTITY = "http://www.wikidata.org/entity/";
const DIRECT = "http://www.wikidata.org/prop/direct/";
/** The property name the traits query gives to its site-link count row. */
export const SITELINKS = "http://wikiba.se/ontology#sitelinks";
/** The most titles that the API accepts in one request. */
const DOCS_PER_REQUEST = 50;
/** An airline's index entry can be 10 KB, so 50 of them fit well inside this. */
const MAX_DOC_BYTES = 3_000_000;
/**
 * The category fallback reads this many entries, in the search's own order (most linked-to first), and ranks them by
 * their number of Wikipedia pages. The query ranks all of them, up to 500, so a longer list is marked as partly ranked.
 */
export const FALLBACK_CHECKED = 150;
const DESCRIBED = 100;

export const INDEX_ROUTE = "Wikidata search index (www.wikidata.org; it keeps statements of every rank)";

const docsSchema = z.object({
  query: z
    .object({
      pages: z.array(
        z.object({
          title: z.string(),
          missing: z.boolean().optional(),
          cirrusdoc: z
            .array(z.object({ source: z.object({ statement_keywords: z.array(z.string()).optional(), sitelink_count: z.number().optional() }) }))
            .optional(),
        }),
      ),
    })
    .optional(),
});

export interface IndexDoc {
  /** Property id to values, such as P31 to ["Q46970"]. A time-valued property, such as P576, is listed with no values. */
  statements: Map<string, string[]>;
  sitelinks: number;
}

/** Splits "P31=Q46970" into its parts. Keywords with qualifiers ("P127=Q1[P1107=0]") repeat a statement, so they are left out. */
export function parseKeywords(keywords: readonly string[]): Map<string, string[]> {
  const statements = new Map<string, string[]>();
  for (const keyword of keywords) {
    if (keyword.includes("[")) continue;
    const match = /^(P\d+)(?:=(.+))?$/.exec(keyword);
    if (!match) continue;
    const values = statements.get(match[1]!) ?? [];
    if (match[2] !== undefined && !values.includes(match[2])) values.push(match[2]);
    statements.set(match[1]!, values);
  }
  return statements;
}

/** Fetches the index entries for some Wikidata ids, 50 per request. Throws if any request fails. */
export async function fetchIndexDocs(ids: readonly string[], operation: string): Promise<Map<string, IndexDoc>> {
  const wanted = sortedIds(ids.filter((id) => /^Q\d+$/.test(id)));
  const docs = new Map<string, IndexDoc>();
  for (let start = 0; start < wanted.length; start += DOCS_PER_REQUEST) {
    const url = new URL(API_URL);
    url.search = new URLSearchParams({
      action: "query",
      prop: "cirrusdoc",
      titles: wanted.slice(start, start + DOCS_PER_REQUEST).join("|"),
      cdincludes: "statement_keywords|sitelink_count",
      format: "json",
      formatversion: "2",
    }).toString();
    const reply = parseReply(PROVIDER, docsSchema, await fetchJson(url, { provider: PROVIDER, operation, maxBytes: MAX_DOC_BYTES }), operation);
    // The API answers for every title asked, if only to say that it is missing. A title left out is a broken reply.
    const answered = new Set((reply.query?.pages ?? []).map(({ title }) => title));
    if (wanted.slice(start, start + DOCS_PER_REQUEST).some((id) => !answered.has(id))) {
      throw new ProviderError(PROVIDER, "invalid_response", "Wikidata's search index left out an entry that was asked for.");
    }
    for (const page of reply.query?.pages ?? []) {
      // A merged entry is a redirect without its own index entry. The query gives nothing for it, so neither does this.
      const source = page.cirrusdoc?.[0]?.source;
      if (page.missing || !source || !/^Q\d+$/.test(page.title)) continue;
      docs.set(page.title, { statements: parseKeywords(source.statement_keywords ?? []), sitelinks: source.sitelink_count ?? 0 });
    }
  }
  return docs;
}

const label = (names: Names, id: string) => names.get(id)?.label ?? id;

/** One row of the traits query. */
export interface TraitsBinding {
  item: { value: string };
  prop: { value: string };
  ids: { value: string };
  labels?: { value: string };
}

const TRAIT_PROPERTIES = ["P31", "P452", "P17", "P749", "P127", "P1454", "P414", "P576"] as const;

/** Turns index entries into the rows the traits query gives: one per entry and property, values joined by spaces. Pure. */
export function traitsRows(docs: ReadonlyMap<string, IndexDoc>, typeNames: Names): TraitsBinding[] {
  const rows: TraitsBinding[] = [];
  for (const id of sortedIds([...docs.keys()])) {
    const statements = docs.get(id)!.statements;
    for (const property of TRAIT_PROPERTIES) {
      const values = statements.get(property);
      if (!values) continue;
      const entities = values.filter((value) => /^Q\d+$/.test(value));
      // A date, such as the closing date P576, has no id: the query gives an empty list for it.
      if (entities.length === 0 && property !== "P576") continue;
      const names = property === "P31" ? entities.flatMap((type) => typeNames.get(type)?.all ?? []) : [];
      rows.push({
        item: { value: `${ENTITY}${id}` },
        prop: { value: `${DIRECT}${property}` },
        ids: { value: entities.join(" ") },
        ...(names.length > 0 ? { labels: { value: [...new Set(names)].join("|") } } : {}),
      });
    }
    rows.push({ item: { value: `${ENTITY}${id}` }, prop: { value: SITELINKS }, ids: { value: String(docs.get(id)!.sitelinks) } });
  }
  return rows;
}

/** The traits that the query would give, from the search index and the entity API. Throws if any part fails. */
export async function fetchTraitsFromIndex(ids: readonly string[]): Promise<{ results: { bindings: TraitsBinding[] } }> {
  const docs = await fetchIndexDocs(ids, "company traits (search index)");
  const typeIds = sortedIds([...docs.values()].flatMap(({ statements }) => statements.get("P31") ?? []).filter((id) => /^Q\d+$/.test(id)));
  const typeNames = await fetchNames(typeIds, false);
  return { results: { bindings: traitsRows(docs, typeNames) } };
}

/** One row of the company descriptions query. */
export interface DescriptionBinding {
  item: { value: string };
  itemLabel: { value: string };
  itemDescription?: { value: string };
  prop: { value: string };
  industry: { value: string };
  industryLabel: { value: string };
  links: { value: string };
  /**
   * Only on this route: every country (P17) the entry lists, of any rank, joined by spaces. The index cannot tell an
   * old country from the current one, so the caller can check them all, as it does for traits from this route.
   */
  countries?: { value: string };
}

export interface DescriptionFilter {
  industryIds: readonly string[];
  typeIds: readonly string[];
  countryIds: readonly string[];
}

/**
 * Picks the entries that the descriptions query would describe: in one of the countries, if any were given, then the
 * 100 with the most Wikipedia pages, ties by id as the query orders them. Pure.
 */
export function pickDescribed(docs: ReadonlyMap<string, IndexDoc>, countryIds: readonly string[]): string[] {
  const inCountry = (doc: IndexDoc) => countryIds.length === 0 || (doc.statements.get("P17") ?? []).some((country) => countryIds.includes(country));
  return [...docs]
    .filter(([, doc]) => inCountry(doc))
    .sort(([a, x], [b, y]) => y.sitelinks - x.sitelinks || (`${ENTITY}${a}` < `${ENTITY}${b}` ? -1 : 1))
    .slice(0, DESCRIBED)
    .map(([id]) => id);
}

/** Turns index entries into the rows the descriptions query gives: one per entry and matching industry or type. Pure. */
export function descriptionRows(docs: ReadonlyMap<string, IndexDoc>, described: readonly string[], filter: DescriptionFilter, names: Names): DescriptionBinding[] {
  const kinds = new Set([...filter.industryIds, ...filter.typeIds]);
  const rows: DescriptionBinding[] = [];
  for (const id of described) {
    const doc = docs.get(id)!;
    const name = names.get(id);
    const countries = (doc.statements.get("P17") ?? []).filter((value) => /^Q\d+$/.test(value));
    for (const property of ["P452", "P31"]) {
      for (const kind of doc.statements.get(property) ?? []) {
        if (!kinds.has(kind)) continue;
        rows.push({
          item: { value: `${ENTITY}${id}` },
          itemLabel: { value: label(names, id) },
          ...(name?.description ? { itemDescription: { value: name.description } } : {}),
          prop: { value: `${DIRECT}${property}` },
          industry: { value: `${ENTITY}${kind}` },
          industryLabel: { value: label(names, kind) },
          links: { value: String(doc.sitelinks) },
          ...(countries.length > 0 ? { countries: { value: sortedIds(countries).join(" ") } } : {}),
        });
      }
    }
  }
  return rows;
}

/**
 * The descriptions that the query would give for a category search's results. Reads the first 150 in the search's
 * order and says how many it read, so a longer list can be marked as partly ranked. Throws if any part fails.
 */
export async function fetchDescriptionsFromIndex(
  companyIds: readonly string[],
  filter: DescriptionFilter,
): Promise<{ results: { bindings: DescriptionBinding[] }; checked: number }> {
  const checked = companyIds.slice(0, FALLBACK_CHECKED);
  const docs = await fetchIndexDocs(checked, "company descriptions (search index)");
  if (docs.size === 0 && checked.length > 0) throw new ProviderError(PROVIDER, "invalid_response", "Wikidata's search index returned no entries.");
  const described = pickDescribed(docs, filter.countryIds);
  const names = await fetchNames(sortedIds([...described, ...filter.industryIds, ...filter.typeIds]), true);
  return { results: { bindings: descriptionRows(docs, described, filter, names) }, checked: checked.length };
}
