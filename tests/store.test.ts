import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TtlCache } from "../src/utils/cache";
import { evidenceCompleteness } from "../src/utils/completeness";
import { fetchJson } from "../src/utils/http";
import { retrievalTime, withRequestScope } from "../src/utils/request-scope";
import { type KeyValueStore, STORE_MAX_AGE_MS, withStore } from "../src/utils/store";

// Mocked: no outside service and no real KV storage are used.

/** An in-memory stand-in for Cloudflare KV. */
function fakeKv() {
  const values = new Map<string, string>();
  const kv: KeyValueStore & { values: Map<string, string>; puts: { key: string; ttl?: number }[] } = {
    values,
    puts: [],
    get: vi.fn(async (key: string) => values.get(key) ?? null),
    put: vi.fn(async (key: string, value: string, options?: { expirationTtl?: number }) => {
      kv.puts.push({ key, ttl: options?.expirationTtl });
      values.set(key, value);
    }),
  };
  return kv;
}

const pending: Promise<unknown>[] = [];
const context = (kv: KeyValueStore) => ({ kv, waitUntil: (work: Promise<unknown>) => void pending.push(work) });
const settleWrites = () => Promise.all(pending.splice(0));

const SPARQL = new URL("https://query.wikidata.org/sparql?query=SELECT%201");
const reply = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { "Content-Type": "application/json" } });

describe("stored Wikidata replies (KV)", () => {
  let calls: number;
  beforeEach(() => {
    calls = 0;
    vi.stubGlobal("fetch", vi.fn(async () => {
      calls += 1;
      return reply({ results: { bindings: [{ n: calls }] } });
    }));
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it("stores a reply for 24 hours and reuses it later with the time it was fetched", async () => {
    const kv = fakeKv();
    const first = await withStore(context(kv), () => withRequestScope(() => fetchJson(SPARQL, { provider: "Wikidata" })));
    await settleWrites();
    expect(calls).toBe(1);
    expect(kv.puts).toHaveLength(1);
    expect(kv.puts[0]!.ttl).toBe(24 * 60 * 60);
    expect(kv.puts[0]!.key).toMatch(/^wikidata:[0-9a-f]{64}$/);
    const fetchedAt = JSON.parse([...kv.values.values()][0]!).fetchedAt as string;

    // Another request, perhaps on another server copy, while Wikidata is down.
    vi.stubGlobal("fetch", vi.fn(async () => { throw new TypeError("network down"); }));
    const later = await withStore(context(kv), () =>
      withRequestScope(async () => {
        const data = await fetchJson(SPARQL, { provider: "Wikidata" });
        return { data, retrieved: retrievalTime("Wikidata"), completeness: evidenceCompleteness("find_competitors", {}) };
      }),
    );
    expect(later.data).toEqual(first);
    expect(later.retrieved).toBe(fetchedAt);
    expect(later.completeness.failed_operations).toEqual([]);
    expect(later.completeness.data_freshness).toEqual([{ provider: "Wikidata", state: "reused_from_storage", reused_data_fetched_at: fetchedAt }]);
  });

  it("never uses a copy that is 24 hours old or more", async () => {
    const kv = fakeKv();
    vi.useFakeTimers({ now: new Date("2026-12-18T00:00:00Z"), toFake: ["Date"] });
    await withStore(context(kv), () => withRequestScope(() => fetchJson(SPARQL, { provider: "Wikidata" })));
    await settleWrites();
    vi.setSystemTime(new Date(Date.parse("2026-12-18T00:00:00Z") + STORE_MAX_AGE_MS));
    await withStore(context(kv), () => withRequestScope(() => fetchJson(SPARQL, { provider: "Wikidata" })));
    expect(calls).toBe(2);
  });

  it("keeps only Wikidata replies, and never a reply that reports an error", async () => {
    const kv = fakeKv();
    await withStore(context(kv), () =>
      withRequestScope(async () => {
        await fetchJson(new URL("https://api.worldbank.org/v2/country/DE"), { provider: "World Bank" });
        await fetchJson(new URL("https://en.wikipedia.org/w/api.php?action=query"), { provider: "Wikipedia" });
      }),
    );
    vi.stubGlobal("fetch", vi.fn(async () => reply({ error: { code: "badvalue", info: "Unrecognised value" } })));
    await withStore(context(kv), () => withRequestScope(() => fetchJson(new URL("https://www.wikidata.org/w/api.php?action=x"), { provider: "Wikidata" })));
    await settleWrites();
    expect(kv.puts).toEqual([]);
  });

  it("asks Wikidata as usual when the store cannot be read or written", async () => {
    const broken: KeyValueStore = {
      get: async () => { throw new Error("KV unavailable"); },
      put: async () => { throw new Error("daily write limit reached"); },
    };
    const data = await withStore(context(broken), () => withRequestScope(() => fetchJson(SPARQL, { provider: "Wikidata" })));
    await settleWrites();
    expect(data).toEqual({ results: { bindings: [{ n: 1 }] } });
  });

  it("stores nothing without a KV binding, as on production", async () => {
    await withRequestScope(() => fetchJson(SPARQL, { provider: "Wikidata" }));
    await withRequestScope(() => fetchJson(SPARQL, { provider: "Wikidata" }));
    expect(calls).toBe(2);
  });

  it("dates a copy in memory by the stored reply it was built from", async () => {
    const kv = fakeKv();
    const old = new Date(Date.now() - 50 * 60 * 1000).toISOString();
    const memory = new TtlCache<string>(60 * 60 * 1000, 10, "Wikidata");
    const fresh = await withStore(context(kv), () =>
      withRequestScope(async () => {
        // Pretend that this request used a stored Wikidata reply fetched 50 minutes ago.
        (await import("../src/utils/request-scope")).noteRetrieval("Wikidata", old);
        memory.set("a", "built from a stored reply");
        return evidenceCompleteness("find_competitors", {});
      }),
    );
    expect(fresh.data_freshness).toEqual([]);
    const reused = await withRequestScope(async () => ({ value: memory.get("a"), completeness: evidenceCompleteness("find_competitors", {}) }));
    expect(reused.value).toBe("built from a stored reply");
    expect(reused.completeness.data_freshness[0]!.reused_data_fetched_at).toBe(old);
  });

  // On staging, a copy built from a reply stored hours earlier expired the moment it was kept. The Wikipedia title
  // lookup keeps titles and reads them straight back, so every Wikipedia signal vanished without any failure,
  // and FedEx got a COMPLETE but wrong list of competitors.
  it("keeps a copy built from an hours-old stored reply long enough to be read back, and never past 24 hours", async () => {
    const start = Date.parse("2026-12-19T15:00:00Z");
    vi.useFakeTimers({ now: start, toFake: ["Date"] });
    const memory = new TtlCache<string>(60 * 60 * 1000, 10, "Wikidata");
    const { noteRetrieval } = await import("../src/utils/request-scope");
    const keptAndReadBack = await withRequestScope(async () => {
      noteRetrieval("Wikidata", new Date(start - 3 * 60 * 60 * 1000).toISOString());
      memory.set("title", "FedEx");
      noteRetrieval("Wikidata", new Date(start - 23.5 * 60 * 60 * 1000).toISOString());
      memory.set("older", "fetched 23.5 hours ago");
      return [memory.get("title"), memory.get("older")];
    });
    expect(keptAndReadBack).toEqual(["FedEx", "fetched 23.5 hours ago"]);

    // Never once the reply it was built from is 24 hours old: here after 30 minutes.
    vi.setSystemTime(start + 31 * 60 * 1000);
    expect(await withRequestScope(async () => [memory.get("title"), memory.get("older")])).toEqual(["FedEx", undefined]);
    // An hour from now at most, as for any copy in memory.
    vi.setSystemTime(start + 59 * 60 * 1000);
    expect(await withRequestScope(async () => memory.get("title"))).toBe("FedEx");
    vi.setSystemTime(start + 61 * 60 * 1000);
    expect(await withRequestScope(async () => memory.get("title"))).toBeUndefined();
  });
});
