import fs from "node:fs";
// Live latency harness: the same file was run against the code before this change (commit efa0ba9) and after it.
// LATENCY_OUT names the output file; LATENCY_COMPANIES the companies, separated by commas.
import { describe, it } from "vitest";
import { clearHealth } from "../src/data-sources/health";
import { clearWikidataCache } from "../src/providers/wikidata";
import { clearIndustryCache } from "../src/providers/wikidata-industry";
import { clearWikipediaCache } from "../src/providers/wikipedia";
import { findCompetitors } from "../src/tools/find-competitors";
import { searchCompany } from "../src/tools/search-company";
import { runTool } from "../src/utils/tool-result";

// Latency harness, identical for the old and the new code. Writes to LATENCY_OUT.
const realFetch = globalThis.fetch;
let counts: Record<string, number> = {};
const counted = (input: RequestInfo | URL, init?: RequestInit) => {
  const host = new URL(String(input instanceof Request ? input.url : input)).hostname;
  counts[host] = (counts[host] ?? 0) + 1;
  return realFetch(input, init);
};
const hanging = ((input: RequestInfo | URL, init?: RequestInit) => {
  const host = new URL(String(input instanceof Request ? input.url : input)).hostname;
  if (host !== "query.wikidata.org") return counted(input, init);
  counts[host] = (counts[host] ?? 0) + 1;
  // The query service accepts the request and never answers, as in the Etihad case.
  return new Promise<Response>((_, reject) => {
    const signal = init?.signal;
    signal?.addEventListener("abort", () => reject(signal.reason ?? new DOMException("aborted", "AbortError")));
  });
}) as typeof fetch;
const clearAll = () => { clearWikidataCache(); clearIndustryCache(); clearWikipediaCache(); clearHealth(); };
const results: unknown[] = [];
const run = async (label: string, tool: string, company: string, mode: "normal" | "query_service_hangs", clear: boolean) => {
  if (clear) clearAll();
  counts = {};
  globalThis.fetch = (mode === "normal" ? counted : hanging) as typeof fetch;
  const started = performance.now();
  const reply: any = await runTool(tool, (): Promise<object> => tool === "search_company" ? searchCompany({ company_name: company }) : findCompetitors({ company_name: company }));
  const ms = Math.round(performance.now() - started);
  globalThis.fetch = realFetch;
  const data = reply.structuredContent ?? {};
  const row = {
    label, tool, company, mode, ms,
    state: reply.isError ? "ERROR:" + String(reply.content?.[0]?.text ?? "").match(/completeness: (\w+)/)?.[1] : data.evidence_completeness?.state ?? null,
    requests: Object.values(counts).reduce((a, b) => a + b, 0), hosts: counts,
    recovered: (data.evidence_completeness?.recovered_operations ?? []).length,
    failed: (data.evidence_completeness?.failed_operations ?? []).map((f: any) => f.operation),
    list: data.potential_competitors?.map((c: any) => c.name) ?? data.results?.slice(0, 1).map((r: any) => r.company_name) ?? null,
  };
  results.push(row);
  console.log(JSON.stringify(row));
};
const out = process.env.LATENCY_OUT ?? "latency.json";
describe("latency", () => {
  for (const company of (process.env.LATENCY_COMPANIES ?? "Etihad Airways,Wizz Air,PepsiCo,Maersk").split(",")) {
    it(company, { timeout: 600_000 }, async () => {
      await run("first_normal", "find_competitors", company, "normal", true);
      await run("cached", "find_competitors", company, "normal", false);
      await run("first_query_service_hangs", "find_competitors", company, "query_service_hangs", true);
      await run("search_first_query_service_hangs", "search_company", company, "query_service_hangs", true);
      fs.writeFileSync(out, JSON.stringify(results, null, 2));
    });
  }
});
