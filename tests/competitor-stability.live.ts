import fs from "node:fs";
import { describe, expect, it } from "vitest";
import { clearWikidataCache } from "../src/providers/wikidata";
import { clearIndustryCache } from "../src/providers/wikidata-industry";
import { clearWikipediaCache } from "../src/providers/wikipedia";
import { findCompetitors } from "../src/tools/find-competitors";
import { withRequestScope } from "../src/utils/request-scope";
import { withStore } from "../src/utils/store";

// Live: records every reply of one real find_competitors run, replays exactly those replies five times, and checks
// that the list, its order and its fingerprints never change. Then asks the live sources again and reports whether
// any change is explained by a source change. Results are written to benchmark/investigation for the reports.

const COMPANIES = ["Emirates", "FedEx", "Vodafone"];
const realFetch = globalThis.fetch;
const clearAll = () => {
  clearWikidataCache();
  clearIndustryCache();
  clearWikipediaCache();
};
const keyOf = (input: unknown, init?: RequestInit) => `${String(input)}\n${typeof init?.body === "string" ? init.body : ""}`;
const fakeKv = () => {
  const values = new Map<string, string>();
  return { get: async (key: string) => values.get(key) ?? null, put: async (key: string, value: string) => void values.set(key, value) };
};
async function run(company: string, kv: ReturnType<typeof fakeKv>) {
  const pending: Promise<unknown>[] = [];
  clearAll();
  const result = await withStore({ kv, waitUntil: (work) => void pending.push(work) }, () => withRequestScope(() => findCompetitors({ company_name: company })));
  await Promise.all(pending);
  return result;
}
const summary = (result: Awaited<ReturnType<typeof findCompetitors>>) => ({
  list: result.potential_competitors.map(({ rank, name, wikidata_id, ranking_signals }) => ({ rank, name, wikidata_id, score: ranking_signals?.score })),
  fingerprints: Object.fromEntries((result.source_snapshot ?? []).map(({ source, fingerprint }) => [source, fingerprint])),
  sources_failed: result.search_details?.sources_failed ?? [],
  changes: result.changes_since_previous_answer,
});

describe("find_competitors stability (live)", () => {
  const evidence: Record<string, unknown> = {};
  for (const company of COMPANIES) {
    it(`gives the same list from the same source data, and explains any live change, for ${company}`, { timeout: 300_000 }, async () => {
      // 1. One live run, recording every reply.
      const recorded = new Map<string, { status: number; body: string }>();
      globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
        const response = await realFetch(input, init);
        const body = await response.text();
        recorded.set(keyOf(input, init), { status: response.status, body });
        return new Response(body, { status: response.status, headers: response.headers });
      }) as typeof fetch;
      const live = summary(await run(company, fakeKv()));
      // 2. Five replays of exactly those replies, with every memory and store emptied first.
      globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
        const reply = recorded.get(keyOf(input, init));
        if (!reply) throw new Error(`Not recorded: ${String(input).slice(0, 80)}`);
        return new Response(reply.body, { status: reply.status });
      }) as typeof fetch;
      const replays = [];
      const replayKv = fakeKv();
      for (let index = 0; index < 5; index += 1) replays.push(summary(await run(company, replayKv)));
      // 3. Two more live runs, compared with the first through the kept snapshot.
      globalThis.fetch = realFetch;
      const liveKv = fakeKv();
      await run(company, liveKv);
      clearAll();
      const again = summary(await run(company, liveKv));
      evidence[company] = { requests_recorded: recorded.size, live, replays: replays.map(({ list, fingerprints, changes }) => ({ list, fingerprints, verdict: changes?.verdict })), live_again: again };
      fs.mkdirSync("benchmark/investigation", { recursive: true });
      fs.writeFileSync("benchmark/investigation/competitor-stability-live.json", JSON.stringify({ run_at: new Date().toISOString(), evidence }, null, 2));
      console.log(JSON.stringify({ company, live: live.list.map(({ name }) => name), sources_failed: live.sources_failed, replay_verdicts: replays.map(({ changes }) => changes?.verdict), live_again: again.changes?.verdict, changed_sources: again.changes?.changed_sources }));

      for (const replay of replays) {
        expect(replay.list).toEqual(replays[0]!.list);
        expect(replay.fingerprints).toEqual(replays[0]!.fingerprints);
      }
      if (live.sources_failed.length === 0) expect(replays[0]!.list).toEqual(live.list);
      const ids = replays[0]!.list.map(({ wikidata_id }) => wikidata_id);
      expect(new Set(ids).size).toBe(ids.length);
      expect(replays.slice(1).every(({ changes }) => changes?.verdict === "no_change")).toBe(true);
      expect(again.changes?.verdict).not.toBe("unexplained_change");
    });
  }
});
