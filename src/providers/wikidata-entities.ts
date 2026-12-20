import { z } from "zod";
import { sortedIds } from "../utils/entity-id";
import { ProviderError } from "../utils/errors";
import { fetchJson } from "../utils/http";
import { parseReply } from "../utils/parse-reply";
import { ISO_CODES_BY_ENTITY } from "./wikidata-iso-codes";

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
const labelsSchema = z.object({
  entities: z.record(z.string(), z.object({ labels: z.record(z.string(), z.object({ value: z.string() })).optional() })),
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
        rows.push({
          item: { value: `${ENTITY}${id}` },
          prop: { value: `${DIRECT}${property}` },
          value: { value: value.value },
          valueLabel: { value: value.entity ? labelFor(value.entity, labels) : value.value },
          ...(iso ? { iso: { value: iso } } : {}),
          pages: { value: pages },
        });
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
    Object.assign(entities, reply.entities);
  }

  const wanted = linkedIds(entities, properties);
  if (wanted.length > LABELS_PER_REQUEST * MAX_LABEL_REQUESTS) {
    throw new ProviderError(PROVIDER, "too_large", "Wikidata lists more linked entries than the fallback can name in one question.");
  }
  const labels = new Map<string, Record<string, { value: string }>>();
  for (let start = 0; start < wanted.length; start += LABELS_PER_REQUEST) {
    const chunk = wanted.slice(start, start + LABELS_PER_REQUEST);
    const url = api({ action: "wbgetentities", ids: chunk.join("|"), props: "labels", languages: "en|mul" });
    const reply = parseReply(PROVIDER, labelsSchema, await fetchJson(url, { provider: PROVIDER, operation: "names of linked entries (entity API)" }), "names of linked entries (entity API)");
    for (const [id, { labels: names }] of Object.entries(reply.entities)) if (names) labels.set(id, names);
  }

  // Country codes: the query reads each linked entry's ISO code (P297). They come from a dated copy of Wikidata's
  // list of entries with such a code (wikidata-iso-codes.ts), because a country's own entry can be several megabytes.
  return { results: { bindings: rowsFromEntities(requested, entities, properties, labels, Date.now()) } };
}
