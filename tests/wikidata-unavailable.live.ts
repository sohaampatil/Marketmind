import fs from "node:fs";
import { afterAll, describe, expect, it, vi } from "vitest";
import { clearHealth } from "../src/data-sources/health";
import { clearWikidataCache } from "../src/providers/wikidata";
import { clearIndustryCache } from "../src/providers/wikidata-industry";
import { clearWikipediaCache } from "../src/providers/wikipedia";
import { findCompetitors } from "../src/tools/find-competitors";
import { searchCompany } from "../src/tools/search-company";
import { runTool } from "../src/utils/tool-result";
import { withStore } from "../src/utils/store";

// Live: real Wikidata and Wikipedia, except that the Wikidata query service is made to fail, as it sometimes does.
// Checks first-time questions with and without it, and with only an older stored copy to fall back on.

const realFetch = globalThis.fetch;
const queryServiceDown = (async (input: RequestInfo | URL, init?: RequestInit) =>
  new URL(String(input)).hostname === "query.wikidata.org" ? new Response("unavailable", { status: 503 }) : realFetch(input, init)) as typeof fetch;
const wikidataDown = (async (input: RequestInfo | URL, init?: RequestInit) =>
  /(^|\.)wikidata\.org$/.test(new URL(String(input)).hostname) ? new Response("unavailable", { status: 503 }) : realFetch(input, init)) as typeof fetch;
const clearAll = () => {
  clearWikidataCache();
  clearIndustryCache();
  clearWikipediaCache();
  clearHealth();
};
const fakeKv = () => {
  const values = new Map<string, string>();
  return { values, get: async (key: string) => values.get(key) ?? null, put: async (key: string, value: string) => void values.set(key, value) };
};
type Reply = { structuredContent?: Record<string, unknown>; isError?: boolean; content: { text: string }[] };
const outcome = (reply: Reply) => {
  const data = reply.structuredContent as Record<string, any> | undefined;
  return {
    is_error: reply.isError ?? false,
    state: data?.evidence_completeness?.state ?? null,
    failed: (data?.evidence_completeness?.failed_operations ?? []).map((failure: any) => `${failure.provider}: ${failure.operation}`),
    recovered: (data?.evidence_completeness?.recovered_operations ?? []).map((item: any) => `${item.provider}: ${item.operation} -> ${item.recovered_by}`),
    stale: (data?.evidence_completeness?.stale_operations ?? []).map((item: any) => `${item.provider}: ${item.operation} (fetched ${item.fetched_at})`),
    company: data?.matched_company?.name ?? data?.results?.[0]?.company_name ?? null,
    // Every result of search_company without its citations, whose fetch times differ.
    results: data?.results?.map(({ source, sources, ...rest }: any) => rest),
    competitors: data?.potential_competitors?.map((item: any) => item.name),
    error_text: reply.isError ? reply.content[0]?.text.slice(0, 300) : undefined,
  };
};
const ask = async (kv: ReturnType<typeof fakeKv> | null, work: () => Promise<Reply>) => {
  const pending: Promise<unknown>[] = [];
  const reply = await withStore(kv ? { kv, waitUntil: (task) => void pending.push(task) } : null, work);
  await Promise.all(pending);
  return reply;
};

const evidence: Record<string, unknown> = {};
afterAll(() => {
  fs.writeFileSync("benchmark/investigation/wikidata-unavailable-live.json", JSON.stringify({ run_at: new Date().toISOString(), evidence }, null, 2));
});

describe("first-time questions with the Wikidata query service unavailable (live)", () => {
  for (const company of ["Ryanair", "Zomato", "Carrefour"]) {
    it(`search_company for ${company}: the same facts through the entity API, listed as recovered`, { timeout: 180_000 }, async () => {
      clearAll();
      globalThis.fetch = realFetch;
      const normal = outcome(await ask(null, () => runTool("search_company", () => searchCompany({ company_name: company }))));
      clearAll();
      globalThis.fetch = queryServiceDown;
      const down = outcome(await ask(null, () => runTool("search_company", () => searchCompany({ company_name: company }))));
      globalThis.fetch = realFetch;
      evidence[`search_company ${company}`] = { normal, query_service_down: down };
      console.log(JSON.stringify({ company, normal: [normal.state, normal.company], down: [down.state, down.company, down.recovered, down.failed] }));
      expect(down.company).toBe(normal.company);
      expect(down.company).not.toBeNull();
      expect(down.results).toEqual(normal.results);
      expect(down.recovered).toEqual(["Wikidata: company facts (SPARQL) -> Wikidata entity API (www.wikidata.org)"]);
      expect(down.state).toBe(normal.state);
    });
  }

  it("find_competitors for Emirates: answered through the fallbacks without a copy; live fallbacks preferred over a 2-day-old copy; STALE with the same list when Wikidata is down altogether", { timeout: 400_000 }, async () => {
    const kv = fakeKv();
    // A normal first-time question, which keeps Wikidata's replies.
    vi.useFakeTimers({ now: new Date(), toFake: ["Date"] });
    clearAll();
    globalThis.fetch = realFetch;
    const normal = outcome(await ask(kv, () => runTool("find_competitors", () => findCompetitors({ company_name: "Emirates" }))));
    // Without any stored copy, and the query service down: every query has a second route.
    clearAll();
    globalThis.fetch = queryServiceDown;
    const downNoCopy = outcome(await ask(fakeKv(), () => runTool("find_competitors", () => findCompetitors({ company_name: "Emirates" }))));
    // Two days later, the query service down: the live second routes come before the stale copies.
    vi.setSystemTime(new Date(Date.now() + 2 * 24 * 60 * 60 * 1000));
    clearAll();
    const downWithCopy = outcome(await ask(kv, () => runTool("find_competitors", () => findCompetitors({ company_name: "Emirates" }))));
    // Still two days later, with both Wikidata hosts down: only the stale copies can stand in.
    clearAll();
    globalThis.fetch = wikidataDown;
    const allDownWithCopy = outcome(await ask(kv, () => runTool("find_competitors", () => findCompetitors({ company_name: "Emirates" }))));
    vi.useRealTimers();
    globalThis.fetch = realFetch;
    evidence["find_competitors Emirates"] = { normal, query_service_down_no_copy: downNoCopy, query_service_down_two_day_old_copy: downWithCopy, wikidata_down_two_day_old_copy: allDownWithCopy };
    console.log(JSON.stringify({ normal: [normal.state, normal.competitors], downNoCopy: [downNoCopy.state, downNoCopy.is_error, downNoCopy.recovered, downNoCopy.failed, downNoCopy.competitors], downWithCopy: [downWithCopy.state, downWithCopy.stale.length, downWithCopy.competitors], allDownWithCopy: [allDownWithCopy.state, allDownWithCopy.stale.length, allDownWithCopy.competitors] }));
    // Without the query service or a copy, the answer comes through the second routes, each listed as recovered.
    expect(downNoCopy.is_error).toBe(false);
    expect(downNoCopy.recovered.some((item: string) => item.startsWith("Wikidata: company facts (SPARQL)"))).toBe(true);
    expect(downNoCopy.recovered.some((item: string) => item.startsWith("Wikidata: company descriptions (SPARQL)"))).toBe(true);
    expect(downNoCopy.recovered.some((item: string) => item.startsWith("Wikidata: company traits (SPARQL)"))).toBe(true);
    expect(downNoCopy.stale).toEqual([]);
    // A failure that remains is never hidden: then the answer is INCOMPLETE, not COMPLETE.
    expect(downNoCopy.state).toBe(downNoCopy.failed.length > 0 ? "INCOMPLETE" : "COMPLETE");
    // With a copy, the live second routes are still used first, so no stale data is needed.
    expect(downWithCopy.stale).toEqual([]);
    // With Wikidata down altogether, the 2-day-old copies stand in, the answer says so, and the list is the same.
    expect(allDownWithCopy.state).toBe("STALE");
    if (normal.state === "COMPLETE") expect(allDownWithCopy.competitors).toEqual(normal.competitors);
  });
});
