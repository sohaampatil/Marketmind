import { z } from "zod";
import { sortedIds } from "../utils/entity-id";
import { ProviderError } from "../utils/errors";
import { fetchJson } from "../utils/http";
import { parseReply } from "../utils/parse-reply";
import { readValue } from "../utils/store";
import { CORRECTIONS_KEY, ISO_CODES_BY_ENTITY, isoCodesWith, isoCorrections } from "./wikidata-iso-codes";

/**
 * A second route to the company facts that the Wikidata query service gives, through Wikidata's own entity API
 * (www.wikidata.org). The query service has no cache and often takes over 15 seconds; the entity API usually answers
 * in about a second. The facts come from the same Wikidata statements, filtered by the same rules as the query:
 * best rank only, and nothing whose end date (P582) has passed. It returns rows of the same shape, so the rest of
 * MarketMind reads them the same way. Nothing is added that Wikidata did not return.
 */

const PROVIDER = "Wikidata";
const API_URL = "https://www.wikidata.org/w/api.php";
const ENTITY = "http://www.wikidata.org/entity/";
const DIRECT = "http://www.wikidata.org/prop/direct/";
/** Entries are fetched a few at a time: one airline's full entry can be close to 1 MB. */
const ENTITIES_PER_REQUEST = 5;
const MAX_ENTITY_BYTES = 3_000_000;
const LABELS_PER_REQUEST = 50;
/** More names than this would use too many of the requests one question may make. The fallback then gives up. */
const MAX_LABEL_REQUESTS = 6;

const snakSchema = z.object({
  snaktype: z.string(),
  datavalue: z.object({ type: z.string(), value: z.unknown() }).optional(),
});
const statementSchema = z.object({
  rank: z.string(),
  mainsnak: snakSchema,
  qualifiers: z.record(z.string(), z.array(snakSchema)).optional(),
});
const entitySchema = z.object({
  id: z.string().optional(),
  missing: z.string().optional(),
  claims: z.record(z.string(), z.array(statementSchema)).optional(),
  sitelinks: z.record(z.string(), z.unknown()).optional(),
});
const entitiesSchema = z.object({ entities: z.record(z.string(), entitySchema) });
const termsSchema = z.record(z.string(), z.object({ value: z.string() }));
const labelsSchema = z.object({
  entities: z.record(z.string(), z.object({ labels: termsSchema.optional(), descriptions: termsSchema.optional() })),
});

export type Entity = z.infer<typeof entitySchema>;
type Statement = z.infer<typeof statementSchema>;
type Snak = z.infer<typeof snakSchema>;

/** One row, in the shape the query service returns. */
export interface FactBinding {
  item: { value: string };
  prop: { value: string };
  value: { value: string };
  valueLabel: { value: string };
  iso?: { value: string };
  pages?: { value: string };
  /** The share held (P1107) on an owner or subsidiary statement, as the query's decimal: "0.20" or, in percent, "4.94". */
  share?: { value: string };
  /** The share's unit, as the query gives it: Q199 (the number one) for a fraction, Q11229 for percent. */
  shareUnit?: { value: string };
}

/** Properties whose statements may record a share held (P1107). */
const SHARE_PROPERTIES = new Set(["P127", "P355"]);
/** The query service names the unit of a plain number after the entry for the number one; the entity API writes "1". */
const UNIT_ONE = `${ENTITY}Q199`;

/** The shares (P1107) recorded on a statement, as the query service writes them: "+0.20" becomes "0.20". */
function sharesOf(statement: Statement): { amount: string; unit: string }[] {
  return (statement.qualifiers?.P1107 ?? []).flatMap((snak) => {
    const value = snak.snaktype === "value" && snak.datavalue?.type === "quantity" ? (snak.datavalue.value as { amount?: unknown; unit?: unknown }) : undefined;
    if (typeof value?.amount !== "string" || typeof value.unit !== "string") return [];
    // The query service writes decimals without trailing zeros: "+1.0000" becomes "1", and "+0.20" becomes "0.2".
    const amount = value.amount.replace(/^\+/, "").replace(/(\.\d*?)0+$/, "$1").replace(/\.$/, "");
    return [{ amount, unit: value.unit === "1" ? UNIT_ONE : value.unit }];
  });
}

/** The query service writes Wikidata's "+1985-00-00T00:00:00Z" (a year only) as "1985-01-01T00:00:00Z". */
export function normaliseTime(time: string): string {
  return time.replace(/^\+/, "").replace(/^(-?\d+)-00-00T/, "$1-01-01T").replace(/^(-?\d+-\d\d)-00T/, "$1-01T");
}

/** A snak's value as the query service gives it: an entity address, a date, or text. Null for "unknown" or "none". */
function valueOf(snak: Snak): { value: string; entity: string | null } | null {
  if (snak.snaktype !== "value" || !snak.datavalue) return null;
  const { type, value } = snak.datavalue;
  if (type === "wikibase-entityid") {
    const id = (value as { id?: unknown }).id;
    return typeof id === "string" && /^Q\d+$/.test(id) ? { value: `${ENTITY}${id}`, entity: id } : null;
  }
  if (type === "time") {
    const time = (value as { time?: unknown }).time;
    return typeof time === "string" ? { value: normaliseTime(time), entity: null } : null;
  }
  if (type === "string") return typeof value === "string" ? { value, entity: null } : null;
  return null;
}

/** True if the statement has an end date (P582) that has passed, as the query's NOT_ENDED filter checks. */
function hasEnded(statement: Statement, now: number): boolean {
  return (statement.qualifiers?.P582 ?? []).some((snak) => {
    const end = valueOf(snak);
    if (!end || snak.datavalue?.type !== "time") return false;
    const at = Date.parse(end.value);
    return Number.isFinite(at) && at < now;
  });
}

/** The statements the query service marks as best rank: the preferred ones if any, otherwise the normal ones. */
function bestRank(statements: Statement[]): Statement[] {
  const preferred = statements.filter(({ rank }) => rank === "preferred");
  return preferred.length > 0 ? preferred : statements.filter(({ rank }) => rank === "normal");
}

/** The English name, or the multilingual one, as the query's label service "en,mul" gives it. Otherwise the id. */
const labelFor = (id: string, labels: Map<string, Record<string, { value: string }>>) => {
  const names = labels.get(id);
  return names?.en?.value ?? names?.mul?.value ?? id;
};

/**
 * Turns entity-API entries into the rows the facts query would give for the same entries.
 * Pure, so that it can be tested against recorded replies.
 */
export function rowsFromEntities(
  requested: string[],
  entities: Record<string, Entity>,
  properties: readonly string[],
  labels: Map<string, Record<string, { value: string }>>,
  now: number,
  codes: Readonly<Record<string, string>> = ISO_CODES_BY_ENTITY,
): FactBinding[] {
  const rows: FactBinding[] = [];
  for (const id of sortedIds(requested)) {
    const entity = entities[id];
    // A merged entry comes back under its new id. The query service gives nothing for the old id, so neither does this.
    if (!entity || entity.missing !== undefined || entity.id !== id) continue;
    const pages = String(Object.keys(entity.sitelinks ?? {}).length);
    for (const property of properties) {
      for (const statement of bestRank(entity.claims?.[property] ?? [])) {
        if (hasEnded(statement, now)) continue;
        const value = valueOf(statement.mainsnak);
        if (!value) continue;
        const iso = value.entity && Object.hasOwn(codes, value.entity) ? codes[value.entity] : undefined;
        // The query gives one row per share recorded on the statement, or one row without a share if there is none.
        const shares: ({ amount: string; unit: string } | null)[] = SHARE_PROPERTIES.has(property) ? sharesOf(statement) : [];
        for (const share of shares.length > 0 ? shares : [null]) {
          rows.push({
            item: { value: `${ENTITY}${id}` },
            prop: { value: `${DIRECT}${property}` },
            value: { value: value.value },
            valueLabel: { value: value.entity ? labelFor(value.entity, labels) : value.value },
            ...(iso ? { iso: { value: iso } } : {}),
            pages: { value: pages },
            ...(share !== null ? { share: { value: share.amount }, shareUnit: { value: share.unit } } : {}),
          });
        }
      }
    }
  }
  return rows;
}

/** The entity ids a set of entries points to, through the given properties, in a fixed order. */
export function linkedIds(entities: Record<string, Entity>, properties: readonly string[]): string[] {
  const ids: string[] = [];
  for (const entity of Object.values(entities)) {
    for (const property of properties) {
      for (const statement of entity.claims?.[property] ?? []) {
        const value = valueOf(statement.mainsnak);
        if (value?.entity) ids.push(value.entity);
      }
    }
  }
  return sortedIds(ids);
}

const api = (params: Record<string, string>) => {
  const url = new URL(API_URL);
  url.search = new URLSearchParams({ ...params, format: "json", formatversion: "2" }).toString();
  return url;
};

const OPERATION = "company facts (entity API)";

type Terms = Record<string, { value: string }>;

/** The English and multilingual names (and descriptions, if asked for) of some entries, 50 per request. Throws if any request fails. */
async function fetchLabelRecords(ids: readonly string[], withDescriptions: boolean): Promise<Map<string, { labels: Terms; descriptions: Terms }>> {
  const wanted = sortedIds(ids.filter((id) => /^Q\d+$/.test(id)));
  if (wanted.length > LABELS_PER_REQUEST * MAX_LABEL_REQUESTS) {
    throw new ProviderError(PROVIDER, "too_large", "Wikidata lists more linked entries than the fallback can name in one question.");
  }
  const records = new Map<string, { labels: Terms; descriptions: Terms }>();
  for (let start = 0; start < wanted.length; start += LABELS_PER_REQUEST) {
    const chunk = wanted.slice(start, start + LABELS_PER_REQUEST);
    const url = api({ action: "wbgetentities", ids: chunk.join("|"), props: withDescriptions ? "labels|descriptions" : "labels", languages: "en|mul" });
    const reply = parseReply(PROVIDER, labelsSchema, await fetchJson(url, { provider: PROVIDER, operation: "names of linked entries (entity API)" }), "names of linked entries (entity API)");
    for (const [id, { labels, descriptions }] of Object.entries(reply.entities)) {
      if (labels || descriptions) records.set(id, { labels: labels ?? {}, descriptions: descriptions ?? {} });
    }
  }
  return records;
}

/** For each entry: its name as the query's label service "en,mul" gives it, every English and multilingual name, and its description. */
export type Names = Map<string, { label: string | null; all: string[]; description: string | null }>;

export async function fetchNames(ids: readonly string[], withDescriptions: boolean): Promise<Names> {
  const names: Names = new Map();
  for (const [id, record] of await fetchLabelRecords(ids, withDescriptions)) {
    const all = [...new Set([record.labels.en?.value, record.labels.mul?.value].filter((value): value is string => Boolean(value)))];
    names.set(id, { label: all[0] ?? null, all, description: record.descriptions?.en?.value ?? record.descriptions?.mul?.value ?? null });
  }
  return names;
}

/**
 * Fetches the facts the query service would give, through the entity API. Throws if any part fails, so that a
 * partial result is never passed off as the full one.
 */
export async function fetchFactsFromEntities(ids: string[], properties: readonly string[]): Promise<{ results: { bindings: FactBinding[] } }> {
  const requested = sortedIds(ids);
  const entities: Record<string, Entity> = {};
  for (let start = 0; start < requested.length; start += ENTITIES_PER_REQUEST) {
    const chunk = requested.slice(start, start + ENTITIES_PER_REQUEST);
    const url = api({ action: "wbgetentities", ids: chunk.join("|"), props: "claims|sitelinks" });
    const reply = parseReply(PROVIDER, entitiesSchema, await fetchJson(url, { provider: PROVIDER, operation: OPERATION, maxBytes: MAX_ENTITY_BYTES }), OPERATION);
    // The API always answers for each id asked, if only to say that it is missing. No answer at all is a broken reply.
    if (chunk.some((id) => !Object.hasOwn(reply.entities, id))) {
      throw new ProviderError(PROVIDER, "invalid_response", "Wikidata's entity API left out an entry that was asked for.");
    }
    Object.assign(entities, reply.entities);
  }

  const labels = new Map([...(await fetchLabelRecords(linkedIds(entities, properties), false))].map(([id, record]) => [id, record.labels]));

  // Country codes: the query reads each linked entry's ISO code (P297). They come from a dated copy of Wikidata's
  // list of entries with such a code (wikidata-iso-codes.ts), because a country's own entry can be several megabytes.
  // Differences that a live query found, here or in another copy of the Worker (kept in KV), replace the copy's codes.
  const kept = (await readValue<Record<string, string | null>>(CORRECTIONS_KEY)) ?? {};
  const found = new Map([...Object.entries(kept), ...isoCorrections()]);
  return { results: { bindings: rowsFromEntities(requested, entities, properties, labels, Date.now(), isoCodesWith(found)) } };
}

/** One row of the company details query. */
export interface DetailBinding {
  kind: { value: string };
  value: { value: string };
  valueLabel: { value: string };
  unitLabel?: { value: string };
  date?: { value: string };
}

const quantitySchema = z.object({ amount: z.string(), unit: z.string() });

/**
 * Turns one entity-API entry into the rows the details query gives: operating areas (P2541, best rank, not ended), and
 * every employee count (P1128) and revenue (P2139) that is not deprecated, with its unit and each point in time (P585). Pure.
 */
export function detailRows(entity: Entity, names: ReadonlyMap<string, { label: string | null }>): DetailBinding[] {
  const rows: DetailBinding[] = [];
  for (const statement of bestRank(entity.claims?.P2541 ?? [])) {
    if (hasEnded(statement, Date.now())) continue;
    const value = valueOf(statement.mainsnak);
    if (value?.entity) rows.push({ kind: { value: "area" }, value: { value: value.value }, valueLabel: { value: names.get(value.entity)?.label ?? value.entity } });
  }
  for (const [kind, property] of [["employees", "P1128"], ["revenue", "P2139"]] as const) {
    for (const statement of entity.claims?.[property] ?? []) {
      if (statement.rank === "deprecated" || statement.mainsnak.snaktype !== "value" || statement.mainsnak.datavalue?.type !== "quantity") continue;
      const quantity = quantitySchema.safeParse(statement.mainsnak.datavalue.value);
      if (!quantity.success) continue;
      const amount = quantity.data.amount.replace(/^\+/, "");
      // The query service names the unit of a plain count "1", after the entry for the number one.
      const unitId = /\/entity\/(Q\d+)$/.exec(quantity.data.unit)?.[1];
      const unitLabel = quantity.data.unit === "1" ? "1" : unitId ? (names.get(unitId)?.label ?? unitId) : null;
      if (unitLabel === null) continue;
      const dates = (statement.qualifiers?.P585 ?? []).flatMap((snak) => {
        const date = valueOf(snak);
        return date && snak.datavalue?.type === "time" ? [date.value] : [];
      });
      for (const date of dates.length > 0 ? dates : [null]) {
        rows.push({ kind: { value: kind }, value: { value: amount }, valueLabel: { value: amount }, unitLabel: { value: unitLabel }, ...(date ? { date: { value: date } } : {}) });
      }
    }
  }
  return rows;
}

/** The ids a details query needs names for: the operating areas and the units of the figures. */
function detailIds(entity: Entity): string[] {
  const ids = linkedIds({ entity }, ["P2541"]);
  for (const property of ["P1128", "P2139"]) {
    for (const statement of entity.claims?.[property] ?? []) {
      const unit = quantitySchema.safeParse(statement.mainsnak.datavalue?.value);
      const id = unit.success ? /\/entity\/(Q\d+)$/.exec(unit.data.unit)?.[1] : undefined;
      if (id) ids.push(id);
    }
  }
  return sortedIds([...new Set(ids)]);
}

/** The details the query service would give for one company, through the entity API. Throws if any part fails. */
export async function fetchDetailsFromEntities(id: string): Promise<{ results: { bindings: DetailBinding[] } }> {
  const url = api({ action: "wbgetentities", ids: id, props: "claims" });
  const operation = "company details (entity API)";
  const reply = parseReply(PROVIDER, entitiesSchema, await fetchJson(url, { provider: PROVIDER, operation, maxBytes: MAX_ENTITY_BYTES }), operation);
  const entity = reply.entities[id];
  // The API always answers for each id asked, if only to say that it is missing. No answer at all is a broken reply.
  if (!entity) throw new ProviderError(PROVIDER, "invalid_response", "Wikidata's entity API left out the entry that was asked for.");
  if (entity.missing !== undefined || entity.id !== id) return { results: { bindings: [] } };
  return { results: { bindings: detailRows(entity, await fetchNames(detailIds(entity), false)) } };
}
