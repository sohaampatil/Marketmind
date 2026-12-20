import fs from "node:fs";
import { afterAll, describe, expect, it, vi } from "vitest";
import { clearHealth } from "../src/data-sources/health";
import { clearWikidataCache, searchWikidata } from "../src/providers/wikidata";
import { clearIndustryCache, getTraits } from "../src/providers/wikidata-industry";
import { clearWikipediaCache, findSimilarArticles } from "../src/providers/wikipedia";
import { findCompetitors } from "../src/tools/find-competitors";
import { recoveries, withRequestScope } from "../src/utils/request-scope";
import { runTool } from "../src/utils/tool-result";

// Live investigation of the second traits route (Wikidata's search index), for the staging validation.
// 1. Values: for the similar articles of each company, the traits from the query service and from the search index
//    are compared, and every value that differs is looked up in Wikidata's entity API to see why: its statement rank,
//    whether a preferred statement exists beside it, and whether it has an end date.
// 2. Effect: find_competitors is run normally and with only the traits query failing, and the two answers are compared
//    for list changes, duplicate entries, same-group entries and conflicting descriptions.
// To keep the second comparison about traits only, the query-service breaker is switched off in this file: otherwise
// the forced traits failure would send every later query to its own fallback for a minute.
// Writes benchmark/investigation/traits-audit-live.json.

vi.mock("../src/data-sources/health", async (original) => ({ ...(await original<typeof import("../src/data-sources/health")>()), tripBreaker: () => {} }));


const COMPANIES = (process.env.AUDIT_COMPANIES ?? "Emirates,PepsiCo,Maersk,Zomato,Vodafone,Lufthansa,Tesco,Toyota,Spotify,Heineken,Careem,Walkers").split(",");
const USER_AGENT = "MarketMind-MCP-bot/0.2 (https://github.com/sohaampatil/Marketmind)";
const realFetch = globalThis.fetch;
const isTraitsQuery = (input: RequestInfo | URL, init?: RequestInit) =>
  new URL(String(input instanceof Request ? input.url : input)).hostname === "query.wikidata.org" && String(init?.body ?? input).includes("P1454");
const traitsDown = (async (input: RequestInfo | URL, init?: RequestInit) =>
  isTraitsQuery(input, init) ? new Response("unavailable", { status: 503 }) : realFetch(input, init)) as typeof fetch;
const clearAll = () => {
  clearWikidataCache();
  clearIndustryCache();
  clearWikipediaCache();
  clearHealth();
};
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

type Statement = { rank: string; mainsnak: { datavalue?: { value?: { id?: string } } }; qualifiers?: Record<string, { datavalue?: { value?: { time?: string } } }[]> };
/** Current statements of the given entries, from the entity API. */
async function claimsOf(ids: string[]): Promise<Map<string, Record<string, Statement[]>>> {
  const claims = new Map<string, Record<string, Statement[]>>();
  for (let at = 0; at < ids.length; at += 50) {
    const url = `https://www.wikidata.org/w/api.php?${new URLSearchParams({ action: "wbgetentities", ids: ids.slice(at, at + 50).join("|"), props: "claims", format: "json", formatversion: "2" })}`;
    const reply = (await (await realFetch(url, { headers: { "User-Agent": USER_AGENT } })).json()) as { entities: Record<string, { claims?: Record<string, Statement[]> }> };
    for (const [id, entity] of Object.entries(reply.entities)) claims.set(id, entity.claims ?? {});
  }
  return claims;
}

const FIELD_PROPERTIES: Record<string, string[]> = { typeIds: ["P31"], industryIds: ["P452"], countryIds: ["P17"], ownerIds: ["P749", "P127"] };
const today = new Date().toISOString().slice(0, 10);
/** Why a value is in one route's traits and not the other's, from the entry's current statements. */
function explain(statements: Record<string, Statement[]>, properties: string[], value: string) {
  const reasons: string[] = [];
  for (const property of properties) {
    const all = statements[property] ?? [];
    const matching = all.filter((statement) => statement.mainsnak.datavalue?.value?.id === value);
    if (matching.length === 0) continue;
    const hasPreferred = all.some((statement) => statement.rank === "preferred");
    for (const statement of matching) {
      const ended = statement.qualifiers?.P582?.some((qualifier) => (qualifier.datavalue?.value?.time ?? "").slice(1, 11) < today) ?? false;
      if (statement.rank === "deprecated") reasons.push(`${property}: deprecated statement`);
      else if (statement.rank === "normal" && hasPreferred) reasons.push(`${property}: normal rank beside a preferred statement`);
      else reasons.push(`${property}: ${statement.rank} rank${ended ? ", with a past end date" : ""}`);
    }
  }
  return reasons.length > 0 ? reasons : ["not in the entry now (one of the two routes is out of date)"];
}
/**
 * Sorts each reason into a kind. The query service keeps best-rank statements only; the index keeps every rank. A
 * best-rank statement that one route lacks means that route has not caught up with an edit yet; a value that is no
 * longer in the entry means the route that has it has not caught up.
 */
function kindOf(reasons: string[], side: string) {
  if (reasons.some((reason) => reason.includes("deprecated"))) return "deprecated";
  if (reasons.some((reason) => reason.includes("beside a preferred"))) return "lower_rank_beside_preferred";
  if (reasons.some((reason) => reason.includes("not in the entry now"))) return side === "only_index" ? "index_out_of_date" : "query_out_of_date";
  return side === "only_index" ? "query_out_of_date" : "index_out_of_date";
}

const evidence: Record<string, unknown> = {};
const totals: Record<string, number> = {};
afterAll(() => {
  fs.writeFileSync(
    process.env.AUDIT_OUT ?? "benchmark/investigation/traits-audit-live.json",
    JSON.stringify({ run_at: new Date().toISOString(), method: "Breaker switched off in this test only; no stored copies; memory cleared before each run.", totals, evidence }, null, 2),
  );
});

describe("second traits route: values and effect on competitor lists (live)", () => {
  for (const company of COMPANIES) {
    it(company, { timeout: 600_000 }, async () => {
      // 1. Values.
      clearAll();
      globalThis.fetch = realFetch;
      const id = (await withRequestScope(() => searchWikidata(company))).entities[0]!.id;
      const ids = (await withRequestScope(() => findSimilarArticles([id]))).articles.map((article) => article.id);
      const fromQuery = await withRequestScope(() => getTraits(ids));
      clearAll();
      globalThis.fetch = traitsDown;
      const fromIndex = await withRequestScope(() => getTraits(ids));
      globalThis.fetch = realFetch;
      const statements = await claimsOf(ids);
      const differences: unknown[] = [];
      let identical = 0;
      for (const entry of ids) {
        const [a, b] = [fromQuery.get(entry), fromIndex.get(entry)];
        if (!a || !b) {
          differences.push({ id: entry, only_in: a ? "query" : "index" });
          totals.entry_missing = (totals.entry_missing ?? 0) + 1;
          continue;
        }
        let same = true;
        for (const [field, properties] of Object.entries(FIELD_PROPERTIES)) {
          const [x, y] = [new Set((a as any)[field] as string[]), new Set((b as any)[field] as string[])];
          for (const [value, side] of [...[...y].filter((v) => !x.has(v)).map((v) => [v, "only_index"]), ...[...x].filter((v) => !y.has(v)).map((v) => [v, "only_query"])]) {
            const reasons = explain(statements.get(entry) ?? {}, properties, value!);
            const kind = kindOf(reasons, side!);
            totals[`${side}:${kind}`] = (totals[`${side}:${kind}`] ?? 0) + 1;
            differences.push({ id: entry, field, value, side, kind, reasons });
            same = false;
          }
        }
        for (const flag of ["isRegistered", "isClosed"] as const) {
          if (a[flag] !== b[flag]) {
            const property = flag === "isClosed" ? ["P576"] : ["P1454", "P414"];
            const ranks = property.flatMap((p) => (statements.get(entry)?.[p] ?? []).map((statement) => `${p}: ${statement.rank}`));
            differences.push({ id: entry, field: flag, query: a[flag], index: b[flag], ranks });
            totals[`${flag}_differs`] = (totals[`${flag}_differs`] ?? 0) + 1;
            same = false;
          }
        }
        // Repeated type names in one route only (the query gives one per language) do not change any decision.
        if (same && JSON.stringify([...new Set(a.typeLabels)].sort()) !== JSON.stringify([...new Set(b.typeLabels)].sort())) {
          differences.push({ id: entry, field: "typeLabels", query: a.typeLabels, index: b.typeLabels });
          totals.type_names_differ = (totals.type_names_differ ?? 0) + 1;
          same = false;
        }
        if (same) identical++;
      }
      totals.entries = (totals.entries ?? 0) + ids.length;
      totals.identical = (totals.identical ?? 0) + identical;

      // 2. Effect on the answer.
      const answer = async () => {
        clearAll();
        return withRequestScope(async () => ({ reply: (await runTool("find_competitors", () => findCompetitors({ company_name: company }))) as any, recovered: recoveries().map((item) => item.operation) }));
      };
      globalThis.fetch = realFetch;
      const normal = await answer();
      globalThis.fetch = traitsDown;
      const down = await answer();
      globalThis.fetch = realFetch;
      const listOf = (run: typeof normal) =>
        ((run.reply.structuredContent?.potential_competitors ?? []) as any[]).map((item) => ({ id: item.wikidata_id, name: item.name, role: item.ownership?.role, description: item.description }));
      const [a, b] = [listOf(normal), listOf(down)];
      const conflicting = b.filter((item) => a.some((other) => other.id === item.id && other.description !== item.description)).map((item) => item.id);
      const duplicates = (list: typeof a) => list.length - new Set(list.map((item) => item.id)).size;
      const effect = {
        state: [normal.reply.structuredContent?.evidence_completeness?.state ?? "error", down.reply.structuredContent?.evidence_completeness?.state ?? "error"],
        recovered_in_traits_down_run: down.recovered,
        normal: a.map((item) => item.name),
        traits_down: b.map((item) => item.name),
        same_entries: JSON.stringify(a.map((item) => item.id).sort()) === JSON.stringify(b.map((item) => item.id).sort()),
        same_order: JSON.stringify(a.map((item) => item.id)) === JSON.stringify(b.map((item) => item.id)),
        added: b.filter((item) => !a.some((other) => other.id === item.id)).map((item) => item.name),
        removed: a.filter((item) => !b.some((other) => other.id === item.id)).map((item) => item.name),
        duplicates: [duplicates(a), duplicates(b)],
        same_group_listed: [a, b].map((list) => list.filter((item) => item.role && item.role !== "independent_company").map((item) => item.name)),
        conflicting_descriptions: conflicting,
      };
      evidence[company] = { id, entries: ids.length, identical, differences, effect };
      console.log(JSON.stringify({ company, entries: ids.length, identical, effect: { ...effect, normal: undefined, traits_down: undefined } }));
      await wait(3_000);

      // Defects in any answer: duplicate entries, or two descriptions of one entry.
      expect(effect.duplicates).toEqual([0, 0]);
      expect(effect.conflicting_descriptions).toEqual([]);
    });
  }
});
