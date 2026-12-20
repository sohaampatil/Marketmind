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

  it("find_competitors for Emirates: an error naming the failed operations without a copy, STALE with the same list from a 2-day-old copy", { timeout: 300_000 }, async () => {
    const kv = fakeKv();
    // A normal first-time question, which keeps Wikidata's replies.
    vi.useFakeTimers({ now: new Date(), toFake: ["Date"] });
    clearAll();
    globalThis.fetch = realFetch;
    const normal = outcome(await ask(kv, () => runTool("find_competitors", () => findCompetitors({ company_name: "Emirates" }))));
    // Without any stored copy, and the query service down.
    clearAll();
    globalThis.fetch = queryServiceDown;
    const downNoCopy = outcome(await ask(fakeKv(), () => runTool("find_competitors", () => findCompetitors({ company_name: "Emirates" }))));
    // Two days later, the query service down: only the stored copies, now stale, can stand in.
    vi.setSystemTime(new Date(Date.now() + 2 * 24 * 60 * 60 * 1000));
    clearAll();
    const downWithCopy = outcome(await ask(kv, () => runTool("find_competitors", () => findCompetitors({ company_name: "Emirates" }))));
    vi.useRealTimers();
    globalThis.fetch = realFetch;
    evidence["find_competitors Emirates"] = { normal, query_service_down_no_copy: downNoCopy, query_service_down_two_day_old_copy: downWithCopy };
    console.log(JSON.stringify({ normal: [normal.state, normal.competitors], downNoCopy: [downNoCopy.state, downNoCopy.is_error, downNoCopy.failed, downNoCopy.competitors], downWithCopy: [downWithCopy.state, downWithCopy.stale.length, downWithCopy.competitors] }));
    // Without the query service or a copy, the category search and traits cannot be had: either an error that names them,
    // or an answer marked INCOMPLETE. Never COMPLETE.
    if (downNoCopy.is_error) expect(downNoCopy.error_text).toContain("Evidence completeness: UNAVAILABLE.");
    else expect(downNoCopy.state).toBe("INCOMPLETE");
    expect(downWithCopy.state).toBe("STALE");
    if (normal.state === "COMPLETE") expect(downWithCopy.competitors).toEqual(normal.competitors);
  });
});
