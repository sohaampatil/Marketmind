import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TtlCache } from "../src/utils/cache";
import { evidenceCompleteness } from "../src/utils/completeness";
import { fetchJson } from "../src/utils/http";
import { noteRetrieval, noteStale, retrievalTime, withRequestScope } from "../src/utils/request-scope";
import { type KeyValueStore, STALE_MAX_AGE_MS, STORE_MAX_AGE_MS, withStore } from "../src/utils/store";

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

  it("keeps a reply for 7 days, and reuses it within 24 hours with the time it was fetched", async () => {
    const kv = fakeKv();
    const first = await withStore(context(kv), () => withRequestScope(() => fetchJson(SPARQL, { provider: "Wikidata" })));
    await settleWrites();
    expect(calls).toBe(1);
    expect(kv.puts).toHaveLength(1);
    // Kept 7 days, so that it can stand in, labelled stale, if Wikidata later fails.
    expect(kv.puts[0]!.ttl).toBe(7 * 24 * 60 * 60);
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

  it("asks Wikidata again, and uses its reply, once a copy is 24 hours old", async () => {
    const kv = fakeKv();
    vi.useFakeTimers({ now: new Date("2026-12-18T00:00:00Z"), toFake: ["Date"] });
    await withStore(context(kv), () => withRequestScope(() => fetchJson(SPARQL, { provider: "Wikidata" })));
    await settleWrites();
    vi.setSystemTime(new Date(Date.parse("2026-12-18T00:00:00Z") + STORE_MAX_AGE_MS));
    const again = await withStore(context(kv), () => withRequestScope(async () => ({ data: await fetchJson(SPARQL, { provider: "Wikidata" }), completeness: evidenceCompleteness("find_competitors", {}) })));
    expect(calls).toBe(2);
    expect(again.data).toEqual({ results: { bindings: [{ n: 2 }] } });
    expect(again.completeness.stale_operations).toEqual([]);
    expect(again.completeness.data_freshness[0]!.state).toBe("live");
  });

  const down = () => vi.stubGlobal("fetch", vi.fn(async () => { throw new TypeError("network down"); }));
  const ask = (kv: KeyValueStore, fallback?: { name: string; run: () => Promise<unknown> }) =>
    withStore(context(kv), () =>
      withRequestScope(async () => {
        const data = await fetchJson(SPARQL, { provider: "Wikidata", operation: "company facts (SPARQL)", ...(fallback ? { fallback } : {}) }).catch((error: Error) => error);
        return { data, retrieved: retrievalTime("Wikidata"), completeness: evidenceCompleteness("find_competitors", { status: "ok" }) };
      }),
    );

  it("uses a copy 1 to 7 days old only when Wikidata fails, and labels the answer STALE with the fetch time", async () => {
    const kv = fakeKv();
    const fetchedAt = "2026-12-15T00:00:00.000Z";
    vi.useFakeTimers({ now: new Date(fetchedAt), toFake: ["Date"] });
    await withStore(context(kv), () => withRequestScope(() => fetchJson(SPARQL, { provider: "Wikidata" })));
    await settleWrites();
    vi.setSystemTime(new Date(Date.parse(fetchedAt) + 3 * 24 * 60 * 60 * 1000));
    down();
    const result = await ask(kv);
    expect(result.data).toEqual({ results: { bindings: [{ n: 1 }] } });
    expect(result.retrieved).toBe(fetchedAt);
    expect(result.completeness.state).toBe("STALE");
    expect(result.completeness.reason).toContain(`copy fetched ${fetchedAt}`);
    expect(result.completeness.stale_operations).toEqual([{ provider: "Wikidata", operation: "company facts (SPARQL)", failure: "unavailable", fetched_at: fetchedAt }]);
    expect(result.completeness.failed_operations).toEqual([]);
    expect(result.completeness.data_freshness).toEqual([{ provider: "Wikidata", state: "includes_stale_copy", reused_data_fetched_at: fetchedAt }]);
  });

  it("never uses a copy 7 days old or more: the failure stands", async () => {
    const kv = fakeKv();
    vi.useFakeTimers({ now: new Date("2026-12-10T00:00:00Z"), toFake: ["Date"] });
    await withStore(context(kv), () => withRequestScope(() => fetchJson(SPARQL, { provider: "Wikidata" })));
    await settleWrites();
    vi.setSystemTime(new Date(Date.parse("2026-12-10T00:00:00Z") + STALE_MAX_AGE_MS));
    down();
    const result = await ask(kv);
    expect(result.data).toBeInstanceOf(Error);
    expect(result.completeness.state).toBe("INCOMPLETE");
    expect(result.completeness.stale_operations).toEqual([]);
    expect(result.completeness.failed_operations.map(({ operation }) => operation)).toEqual(["company facts (SPARQL)"]);
  });

  it("prefers a live fallback from the same source to a stale copy, and lists the operation as recovered", async () => {
    const kv = fakeKv();
    vi.useFakeTimers({ now: new Date("2026-12-15T00:00:00Z"), toFake: ["Date"] });
    await withStore(context(kv), () => withRequestScope(() => fetchJson(SPARQL, { provider: "Wikidata" })));
    await settleWrites();
    vi.setSystemTime(new Date("2026-12-17T00:00:00Z"));
    down();
    const result = await ask(kv, { name: "Wikidata entity API", run: async () => ({ results: { bindings: [{ n: "fallback" }] } }) });
    expect(result.data).toEqual({ results: { bindings: [{ n: "fallback" }] } });
    expect(result.completeness.state).toBe("COMPLETE");
    expect(result.completeness.recovered_operations).toEqual([{ provider: "Wikidata", operation: "company facts (SPARQL)", failure: "unavailable", recovered_by: "Wikidata entity API" }]);
    expect(result.completeness.failed_operations).toEqual([]);
    expect(result.completeness.stale_operations).toEqual([]);
  });

  it("falls back to a stale copy when the live fallback fails too, and reports the failure when there is neither", async () => {
    const kv = fakeKv();
    vi.useFakeTimers({ now: new Date("2026-12-15T00:00:00Z"), toFake: ["Date"] });
    await withStore(context(kv), () => withRequestScope(() => fetchJson(SPARQL, { provider: "Wikidata" })));
    await settleWrites();
    vi.setSystemTime(new Date("2026-12-17T00:00:00Z"));
    down();
    const failing = { name: "Wikidata entity API", run: async () => { throw new Error("also down"); } };
    const withCopy = await ask(kv, failing);
    expect(withCopy.completeness.state).toBe("STALE");
    expect(withCopy.completeness.recovered_operations).toEqual([]);
    const withoutCopy = await ask(fakeKv(), failing);
    expect(withoutCopy.data).toBeInstanceOf(Error);
    expect(withoutCopy.completeness.state).toBe("INCOMPLETE");
    expect(withoutCopy.completeness.recovered_operations).toEqual([]);
  });

  it("keeps a copy in memory built from stale data for one minute only, and labels it stale when reused", async () => {
    const start = Date.parse("2026-12-19T15:00:00Z");
    vi.useFakeTimers({ now: start, toFake: ["Date"] });
    const memory = new TtlCache<string>(60 * 60 * 1000, 10, "Wikidata");
    const fetchedAt = new Date(start - 3 * 24 * 60 * 60 * 1000).toISOString();
    const readBack = await withRequestScope(async () => {
      noteStale({ provider: "Wikidata", operation: "company facts (SPARQL)", failure: "timeout", fetched_at: fetchedAt });
      noteRetrieval("Wikidata", fetchedAt);
      memory.set("facts", "from a stale copy");
      return memory.get("facts");
    });
    expect(readBack).toBe("from a stale copy");
    vi.setSystemTime(start + 30 * 1000);
    const reused = await withRequestScope(async () => ({ value: memory.get("facts"), completeness: evidenceCompleteness("find_competitors", { status: "ok" }) }));
    expect(reused.value).toBe("from a stale copy");
    expect(reused.completeness.state).toBe("STALE");
    expect(reused.completeness.stale_operations[0]!.fetched_at).toBe(fetchedAt);
    vi.setSystemTime(start + 61 * 1000);
    expect(await withRequestScope(async () => memory.get("facts"))).toBeUndefined();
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
