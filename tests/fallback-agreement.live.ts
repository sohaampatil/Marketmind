import fs from "node:fs";
import { afterAll, describe, expect, it } from "vitest";
import { clearHealth } from "../src/data-sources/health";
import { clearWikidataCache, getCompanyDetails, searchWikidata } from "../src/providers/wikidata";
import { clearIndustryCache, findCountryIds, findIndustryCompanies, getTraits } from "../src/providers/wikidata-industry";
import { clearWikipediaCache, findSimilarArticles } from "../src/providers/wikipedia";
import { recoveries, withRequestScope } from "../src/utils/request-scope";

// Live: each fallback against the route it stands in for, on real data. The fallback is forced by making the primary
// route fail; nothing else changes. Writes the comparison to benchmark/investigation/fallback-agreement-live.json.

const realFetch = globalThis.fetch;
const failing = (test: (url: URL, init?: RequestInit) => boolean) =>
  (async (input: RequestInfo | URL, init?: RequestInit) => (test(new URL(String(input)), init) ? new Response("unavailable", { status: 503 }) : realFetch(input, init))) as typeof fetch;
const queryServiceDown = failing((url) => url.hostname === "query.wikidata.org");
const searchServersDown = failing((url) => url.hostname === "www.wikidata.org" && url.searchParams.get("list") === "search");
const clearAll = () => {
  clearWikidataCache();
  clearIndustryCache();
  clearWikipediaCache();
  clearHealth();
};
/** Runs the same work twice: normally, then with one route failing. Returns both results and what recovered them. */
async function both<T>(work: () => Promise<T>, down: typeof fetch) {
  clearAll();
  globalThis.fetch = realFetch;
  const normal = await withRequestScope(work);
  clearAll();
  globalThis.fetch = down;
  try {
    return await withRequestScope(async () => ({ normal, fallback: await work(), recovered: recoveries().map(({ operation, recovered_by }) => `${operation} -> ${recovered_by}`) }));
  } finally {
    globalThis.fetch = realFetch;
  }
}
type Difference = { id: string; only_in?: string; field?: string; query?: unknown; fallback?: unknown };
const differences = <T extends object>(a: Map<string, T>, b: Map<string, T>): Difference[] =>
  [...new Set([...a.keys(), ...b.keys()])].sort().flatMap((id): Difference[] => {
    const [x, y] = [a.get(id), b.get(id)];
    if (!x || !y) return [{ id, only_in: x ? "query" : "fallback" }];
    const fields = Object.keys({ ...x, ...y }).filter((key) => JSON.stringify((x as any)[key]) !== JSON.stringify((y as any)[key]));
    return fields.map((field) => ({ id, field, query: (x as any)[field], fallback: (y as any)[field] }));
  });

const results: Record<string, unknown> = {};
afterAll(() => fs.writeFileSync("benchmark/investigation/fallback-agreement-live.json", JSON.stringify({ run_at: new Date().toISOString(), results }, null, 2)));

describe("fallbacks against the routes they stand in for (live)", () => {
  it("traits: the query versus Wikidata's search index, for the similar articles of five companies", { timeout: 300_000 }, async () => {
    let entries = 0;
    let same = 0;
    for (const company of ["Emirates", "PepsiCo", "Maersk", "Zomato", "Vodafone"]) {
      const id = (await withRequestScope(() => searchWikidata(company))).entities[0]!.id;
      const ids = (await withRequestScope(() => findSimilarArticles([id]))).articles.map((article) => article.id);
      const run = await both(() => getTraits(ids), queryServiceDown);
      const diff = differences(run.normal, run.fallback);
      entries += run.normal.size;
      same += [...run.normal.keys()].filter((key) => !diff.some((item) => item.id === key)).length;
      results[`traits ${company}`] = { entries: run.normal.size, identical: [...run.normal.keys()].filter((key) => !diff.some((item) => item.id === key)).length, differences: diff, recovered: run.recovered };
      expect(run.recovered).toEqual(["company traits (SPARQL) -> Wikidata search index (www.wikidata.org; it keeps statements of every rank)"]);
    }
    results["traits total"] = { entries, identical: same };
    console.log(JSON.stringify(results["traits total"]));
  });

  for (const [industry, country] of [["airline", "AE"], ["food delivery", "IN"], ["telecommunications", "GB"], ["software", "DE"]] as const) {
    it(`category: ${industry} in ${country}, with the query service down, and with the search servers down`, { timeout: 300_000 }, async () => {
      const toMap = (found: Awaited<ReturnType<typeof findIndustryCompanies>>) => new Map(found.companies.map((company) => [company.id, company]));
      const descriptions = await both(() => findIndustryCompanies(industry, country), queryServiceDown);
      const search = await both(() => findIndustryCompanies(industry, country), searchServersDown);
      const summary = (run: typeof descriptions) => {
        const [normal, fallback] = [toMap(run.normal), toMap(run.fallback)];
        const diff = differences(normal, fallback);
        return {
          query_entries: normal.size,
          fallback_entries: fallback.size,
          identical: [...normal.keys()].filter((key) => fallback.has(key) && !diff.some((item) => item.id === key)).length,
          top_10_same_order: JSON.stringify(run.normal.companies.slice(0, 10).map(({ id }) => id)) === JSON.stringify(run.fallback.companies.slice(0, 10).map(({ id }) => id)),
          total_listed: [run.normal.totalListed, run.fallback.totalListed],
          partially_ranked: [run.normal.partiallyRanked, run.fallback.partiallyRanked],
          differences: diff.slice(0, 40),
          recovered: run.recovered,
        };
      };
      results[`category ${industry} ${country}`] = { query_service_down: summary(descriptions), search_servers_down: summary(search) };
      console.log(JSON.stringify({ industry, country, descriptions: { ...summary(descriptions), differences: undefined }, search: { ...summary(search), differences: undefined } }));
      expect(descriptions.fallback.companies.length).toBeGreaterThan(0);
    });
  }

  it("company details: the query versus the entity API, for six companies", { timeout: 300_000 }, async () => {
    const out: Record<string, unknown> = {};
    let same = 0;
    const companies = ["Emirates", "PepsiCo", "Maersk", "Infosys", "Carrefour", "Ryanair"];
    for (const company of companies) {
      const id = (await withRequestScope(() => searchWikidata(company))).entities[0]!.id;
      const run = await both(() => getCompanyDetails(id), queryServiceDown);
      const strip = ({ retrievedAt, ...rest }: Awaited<ReturnType<typeof getCompanyDetails>>) => rest;
      const identical = JSON.stringify(strip(run.normal)) === JSON.stringify(strip(run.fallback));
      if (identical) same += 1;
      out[company] = { identical, query: strip(run.normal), fallback: strip(run.fallback), recovered: run.recovered };
    }
    results["details"] = { companies: companies.length, identical: same, each: out };
    console.log(JSON.stringify({ details_identical: same, of: companies.length }));
  });

  it("country lookup: the search versus MarketMind's dated copy, for twelve countries", { timeout: 120_000 }, async () => {
    const out: Record<string, unknown> = {};
    for (const code of ["AE", "IN", "GB", "US", "DE", "FR", "JP", "BR", "NG", "TR", "PT", "IS"]) {
      const run = await both(() => findCountryIds(code), searchServersDown);
      out[code] = { search: run.normal, copy: run.fallback, first_same: run.normal[0] === run.fallback[0] };
    }
    results["country lookup"] = out;
    console.log(JSON.stringify(out));
  });
});
