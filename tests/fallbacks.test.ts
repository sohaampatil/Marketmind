import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BREAKER_OPEN_MS, clearHealth } from "../src/data-sources/health";
import { clearWikidataCache, getCompanyDetails, searchWikidata } from "../src/providers/wikidata";
import { detailRows, type Entity } from "../src/providers/wikidata-entities";
import { categoryQuery, clearIndustryCache, countryIdsFromCopy, findCountryIds, getTraits, searchCompanies } from "../src/providers/wikidata-industry";
import { descriptionRows, parseKeywords, pickDescribed, traitsRows } from "../src/providers/wikidata-search-index";
import { clearWikipediaCache } from "../src/providers/wikipedia";
import { evidenceCompleteness } from "../src/utils/completeness";
import { fetchJson, FALLBACK_TIMEOUT_MS, RETRY_BUDGET_MS } from "../src/utils/http";
import { recoveries, sourceFailures, staleUses, withRequestScope } from "../src/utils/request-scope";
import { withStore } from "../src/utils/store";

// Mocked: no outside service is used. Ids follow Wikidata where noted; replies are made up in Wikidata's formats.

const fetchMock = vi.fn<typeof fetch>();
const json = (data: unknown) => new Response(JSON.stringify(data));
const host = (input: unknown) => new URL(String(input)).hostname;
const params = (input: unknown) => new URL(String(input)).searchParams;
const sparql = (init?: RequestInit) => new URLSearchParams(String(init?.body)).get("query") ?? "";
const callsTo = (name: string) => fetchMock.mock.calls.filter(([url]) => host(url) === name).length;
const entity = (id: string) => ({ value: `http://www.wikidata.org/entity/${id}` });
const item = (id: string) => ({ snaktype: "value", datavalue: { type: "wikibase-entityid", value: { id } } });

beforeEach(() => {
  clearWikidataCache();
  clearIndustryCache();
  clearWikipediaCache();
  clearHealth();
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
  vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe("statements from Wikidata's search index", () => {
  it("reads keywords, leaving out qualifiers, and lists a date-valued property with no values", () => {
    const statements = parseKeywords(["P31=Q46970", "P31=Q46970", "P127=Q849363", "P127=Q849363[P1107=0]", "P17=Q30", "P576", "P297=US"]);
    expect([...statements]).toEqual([["P31", ["Q46970"]], ["P127", ["Q849363"]], ["P17", ["Q30"]], ["P576", []], ["P297", ["US"]]]);
  });

  it("turns them into the traits query's rows, with type names, the closing date and the site-link count", () => {
    const docs = new Map([
      ["Q8681", { statements: parseKeywords(["P31=Q46970", "P31=Q4830453", "P17=Q30", "P576"]), sitelinks: 70 }],
      ["Q20", { statements: parseKeywords(["P31=Q46970", "P749=Q9", "P1454=Q5"]), sitelinks: 3 }],
    ]);
    const names = new Map([["Q46970", { label: "airline", all: ["airline"], description: null }], ["Q4830453", { label: "business", all: ["business", "Geschäft"], description: null }]]);
    const rows = traitsRows(docs, names).map(({ item: id, prop, ids, labels }) => [id.value.split("/").pop(), prop.value.split("/").pop(), ids.value, labels?.value ?? null]);
    expect(rows).toEqual([
      ["Q20", "P31", "Q46970", "airline"],
      ["Q20", "P749", "Q9", null],
      ["Q20", "P1454", "Q5", null],
      // The query gives the number of site links as one more row, so both routes give every candidate its prominence.
      ["Q20", "ontology#sitelinks", "3", null],
      ["Q8681", "P31", "Q46970 Q4830453", "airline|business|Geschäft"],
      ["Q8681", "P17", "Q30", null],
      ["Q8681", "P576", "", null],
      ["Q8681", "ontology#sitelinks", "70", null],
    ]);
  });

  it("picks the entries the descriptions query would describe: in the country, most Wikipedia pages first, ties by id", () => {
    const doc = (country: string, sitelinks: number) => ({ statements: parseKeywords([`P17=${country}`, "P452=Q7"]), sitelinks });
    const docs = new Map([["Q5", doc("Q30", 10)], ["Q40", doc("Q30", 50)], ["Q3", doc("Q145", 90)], ["Q10", doc("Q30", 10)]]);
    expect(pickDescribed(docs, ["Q30"])).toEqual(["Q40", "Q10", "Q5"]);
    expect(pickDescribed(docs, [])).toEqual(["Q3", "Q40", "Q10", "Q5"]);
    const names = new Map([["Q40", { label: "Big Co", all: ["Big Co"], description: "a company" }], ["Q7", { label: "software", all: ["software"], description: null }]]);
    const rows = descriptionRows(docs, ["Q40"], { industryIds: ["Q7"], typeIds: [], countryIds: ["Q30"] }, names);
    expect(rows).toEqual([{ item: entity("Q40"), itemLabel: { value: "Big Co" }, itemDescription: { value: "a company" }, prop: { value: "http://www.wikidata.org/prop/direct/P452" }, industry: entity("Q7"), industryLabel: { value: "software" }, links: { value: "50" }, countries: { value: "Q30" } }]);
    // The index cannot tell an old country from a current one, so every country is passed on, for the caller to check (row 12).
    const twoCountries = new Map([["Q406764", { statements: parseKeywords(["P17=Q262", "P17=Q142", "P452=Q7"]), sitelinks: 5 }]]);
    expect(descriptionRows(twoCountries, ["Q406764"], { industryIds: ["Q7"], typeIds: [], countryIds: ["Q142"] }, names)[0]!.countries).toEqual({ value: "Q142 Q262" });
  });
});

describe("company details from the entity API", () => {
  const quantity = (amount: string, unit: string) => ({ snaktype: "value", datavalue: { type: "quantity", value: { amount, unit } } });
  const time = (value: string) => ({ snaktype: "value", datavalue: { type: "time", value: { time: value } } });
  it("gives areas by best rank, and every figure that is not deprecated, with its unit and dates", () => {
    const company: Entity = {
      id: "Q1",
      claims: {
        P2541: [{ rank: "normal", mainsnak: item("Q15") }],
        P1128: [
          { rank: "normal", mainsnak: quantity("+5000", "1"), qualifiers: { P585: [time("+2023-00-00T00:00:00Z")] } },
          { rank: "deprecated", mainsnak: quantity("+1", "1") },
        ],
        P2139: [{ rank: "preferred", mainsnak: quantity("+1.5E9", "http://www.wikidata.org/entity/Q4917") }],
      },
    };
    const names = new Map([["Q15", { label: "Africa" }], ["Q4917", { label: "United States dollar" }]]);
    expect(detailRows(company, names)).toEqual([
      { kind: { value: "area" }, value: entity("Q15"), valueLabel: { value: "Africa" } },
      { kind: { value: "employees" }, value: { value: "5000" }, valueLabel: { value: "5000" }, unitLabel: { value: "1" }, date: { value: "2023-01-01T00:00:00Z" } },
      { kind: { value: "revenue" }, value: { value: "1.5E9" }, valueLabel: { value: "1.5E9" }, unitLabel: { value: "United States dollar" } },
    ]);
  });

  it("is used when the query service fails, and the answer lists the details query as recovered", async () => {
    fetchMock.mockImplementation(async (input) => {
      if (host(input) === "query.wikidata.org") return new Response("", { status: 503 });
      if (params(input).get("props") === "claims") {
        return json({ entities: { Q1: { id: "Q1", claims: { P1128: [{ rank: "normal", mainsnak: { snaktype: "value", datavalue: { type: "quantity", value: { amount: "+42", unit: "1" } } } }] } } } });
      }
      return json({ entities: {} });
    });
    const details = await withRequestScope(async () => ({ details: await getCompanyDetails("Q1"), recovered: recoveries(), failed: sourceFailures() }));
    expect(details.details.employees).toEqual({ value: 42, unit: null, year: null });
    expect(details.recovered).toEqual([{ provider: "Wikidata", operation: "company details (SPARQL)", failure: "unavailable", recovered_by: "Wikidata entity API (www.wikidata.org)" }]);
    expect(details.failed).toEqual([]);
  });
});

describe("first-time questions with the query service down and nothing stored", () => {
  // Answers the search index and entity API as Wikidata would, for two airlines in the United Arab Emirates (Q878).
  const index: Record<string, string[]> = { Q5: ["P31=Q46970", "P17=Q878"], Q6: ["P31=Q46970", "P17=Q878", "P749=Q9"] };
  const labels: Record<string, string> = { Q5: "Sky Air", Q6: "Sun Air", Q46970: "airline" };
  const services = ({ searchDown = false }: { searchDown?: boolean } = {}) =>
    fetchMock.mockImplementation(async (input, init) => {
      const p = params(input);
      if (host(input) === "query.wikidata.org") {
        if (sparql(init).includes("?item wdt:P576 ?closed")) return json({ results: { bindings: [{ item: entity("Q6"), links: { value: "4" } }, { item: entity("Q5"), links: { value: "9" } }] } });
        return new Response("", { status: 503 });
      }
      if (p.get("prop") === "cirrusdoc") {
        const pages = p.get("titles")!.split("|").map((title) => (index[title] ? { title, cirrusdoc: [{ source: { statement_keywords: index[title], sitelink_count: title === "Q5" ? 9 : 4 } }] } : { title, missing: true }));
        return json({ query: { pages } });
      }
      if (p.get("action") === "wbgetentities") {
        return json({ entities: Object.fromEntries(p.get("ids")!.split("|").map((id) => [id, { labels: labels[id] ? { en: { value: labels[id] } } : {} }])) });
      }
      if (p.get("list") === "search") {
        if (searchDown) return new Response("", { status: 503 });
        return json({ query: { searchinfo: { totalhits: 2 }, search: [{ title: "Q5" }, { title: "Q6" }] } });
      }
      return new Response("", { status: 404 });
    });

  it("describes a category through the search index, and says so", async () => {
    services();
    const result = await withRequestScope(async () => ({ found: await searchCompanies({ industryIds: [], typeIds: ["Q46970"], countryIds: ["Q878"] }), recovered: recoveries(), failed: sourceFailures() }));
    expect(result.found.companies.map(({ id, name, sharesType, linkedPages }) => [id, name, sharesType, linkedPages])).toEqual([["Q5", "Sky Air", true, 9], ["Q6", "Sun Air", true, 4]]);
    expect(result.found.partiallyRanked).toBe(false);
    expect(result.recovered.map(({ operation, recovered_by }) => [operation, recovered_by])).toEqual([["company descriptions (SPARQL)", "Wikidata search index (www.wikidata.org; it keeps statements of every rank)"]]);
    expect(result.failed).toEqual([]);
    // The fallback is labelled in the answer's evidence state, which stays COMPLETE because nothing is missing.
    const state = await withRequestScope(async () => {
      await searchCompanies({ industryIds: [], typeIds: ["Q46970"], countryIds: ["Q878"], excludeIds: ["Q1"] });
      return evidenceCompleteness("find_competitors", { found: 1 });
    });
    expect(state.state).toBe("COMPLETE");
    expect(state.recovered_operations).toHaveLength(1);
  });

  it("finds a category through the query service when the search servers fail, with the exact count", async () => {
    services({ searchDown: true });
    const result = await withRequestScope(async () => ({ found: await searchCompanies({ industryIds: [], typeIds: ["Q46970"], countryIds: ["Q878"] }), recovered: recoveries() }));
    expect(result.found.totalListed).toBe(2);
    expect(result.recovered.map(({ operation }) => operation)).toContain("category search");
    expect(result.found.companies.map(({ id }) => id)).toEqual(["Q5", "Q6"]);
  });

  it("gives traits through the search index", async () => {
    services();
    const traits = await withRequestScope(() => getTraits(["Q6", "Q5"]));
    expect(traits.get("Q6")).toMatchObject({ typeIds: ["Q46970"], typeLabels: ["airline"], countryIds: ["Q878"], ownerIds: ["Q9"] });
  });

  it("finds a country's entry in MarketMind's dated copy when the search fails, and never guesses an unknown code", async () => {
    expect(countryIdsFromCopy("AE").query.search).toEqual([{ title: "Q878" }]);
    expect(countryIdsFromCopy("ZZ").query.search).toEqual([]);
    fetchMock.mockImplementation(async () => new Response("", { status: 503 }));
    const result = await withRequestScope(async () => ({ ids: await findCountryIds("AE"), recovered: recoveries() }));
    expect(result.ids).toEqual(["Q878"]);
    expect(result.recovered[0]?.recovered_by).toMatch(/^MarketMind's copy of Wikidata's country codes \(taken \d{4}-\d\d-\d\d\)$/);
    await expect(withRequestScope(() => findCountryIds("ZZ"))).rejects.toMatchObject({ kind: "unavailable" });
  });

  it("finds a company through Wikipedia's search when Wikidata's name search fails, and does not call a failed search 'not found'", async () => {
    fetchMock.mockImplementation(async (input) => {
      if (host(input) === "en.wikipedia.org") {
        return json({ query: { pages: [{ index: 1, title: "Sky Air (airline)", description: "airline in the UAE", pageprops: { wikibase_item: "Q5" } }] } });
      }
      // The facts then come through the entity API, since the query service is down too.
      if (params(input).get("action") === "wbgetentities") {
        const ids = params(input).get("ids")!.split("|");
        return params(input).get("props") === "labels"
          ? json({ entities: Object.fromEntries(ids.map((id) => [id, { labels: { en: { value: "airline" } } }])) })
          : json({ entities: Object.fromEntries(ids.map((id) => [id, { id, claims: { P31: [{ rank: "normal", mainsnak: item("Q46970") }] }, sitelinks: {} }])) });
      }
      return new Response("", { status: 503 });
    });
    const result = await withRequestScope(async () => ({ search: await searchWikidata("Sky Air"), recovered: recoveries() }));
    expect(result.search.entities[0]).toMatchObject({ id: "Q5", name: "Sky Air", description: "airline in the UAE" });
    expect(result.recovered.map(({ operation }) => operation)).toContain("name search");

    clearWikidataCache();
    clearWikipediaCache();
    fetchMock.mockImplementation(async (input) => (host(input) === "en.wikipedia.org" ? json({ query: { pages: [] } }) : new Response("", { status: 503 })));
    await expect(withRequestScope(() => searchWikidata("Nobody Air"))).rejects.toMatchObject({ kind: "unavailable" });
  });

  it("does not take a reply that leaves out an entry for 'no data'", async () => {
    fetchMock.mockImplementation(async (input) => {
      if (host(input) === "query.wikidata.org") return new Response("", { status: 503 });
      if (params(input).get("prop") === "cirrusdoc") return json({ query: { pages: [] } });
      return json({ entities: {} });
    });
    await expect(withRequestScope(() => getTraits(["Q5"]))).rejects.toMatchObject({ provider: "Wikidata" });
  });

  it("writes the category query from ids only, with the country, closure and owner filters", () => {
    const query = categoryQuery({ industryIds: ["Q7"], typeIds: ["Q46970"], countryIds: ["Q878"], excludeIds: ["Q1"] });
    expect(query).toContain("{ VALUES ?industry { wd:Q7 } ?item wdt:P452 ?industry } UNION { VALUES ?type { wd:Q46970 } ?item wdt:P31 ?type }");
    expect(categoryQuery({ industryIds: [], typeIds: ["Q46970"], countryIds: [], excludeIds: [] })).not.toContain("UNION");
    expect(query).toContain("VALUES ?country { wd:Q878 }");
    expect(query).toContain("FILTER NOT EXISTS { ?item wdt:P576 ?closed }");
    expect(query).toContain("VALUES ?owner { wd:Q1 } ?item wdt:P749|wdt:P127 ?owner");
  });
});

describe("not waiting for a service that has stopped answering", () => {
  const query = new URL("https://query.wikidata.org/sparql");
  const ask = (fallback?: () => Promise<unknown>) =>
    fetchJson(query, { provider: "Wikidata", operation: "test query (SPARQL)", init: { method: "POST", body: `query=${Math.random()}` }, ...(fallback ? { fallback: { name: "second route", run: fallback } } : {}) });

  it("gives a request with a fallback 8 seconds, and one without 15", async () => {
    const timeout = vi.spyOn(AbortSignal, "timeout");
    fetchMock.mockImplementation(async () => json({ results: { bindings: [] } }));
    await ask(async () => ({}));
    await ask();
    expect(timeout.mock.calls.map(([ms]) => ms)).toEqual([FALLBACK_TIMEOUT_MS, 15_000]);
    expect(FALLBACK_TIMEOUT_MS).toBe(8_000);
  });

  it("skips the query service for a minute after it times out, going straight to the fallback, then tries it again", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: Date.parse("2026-12-20T12:00:00Z") });
    fetchMock.mockRejectedValue(new DOMException("slow", "TimeoutError"));
    const fallback = vi.fn(async () => ({ results: { bindings: [] } }));
    const first = await withRequestScope(async () => (await ask(fallback), recoveries()));
    expect(first[0]).toMatchObject({ failure: "timeout", recovered_by: "second route" });
    expect(callsTo("query.wikidata.org")).toBe(1);

    // Another question in the same copy of the Worker, 30 seconds later: no request to the query service at all.
    vi.setSystemTime(Date.parse("2026-12-20T12:00:30Z"));
    const second = await withRequestScope(async () => (await ask(fallback), recoveries()));
    expect(callsTo("query.wikidata.org")).toBe(1);
    expect(second[0]).toMatchObject({ failure: "unavailable", recovered_by: "second route" });
    expect(fallback).toHaveBeenCalledTimes(2);

    // Without a fallback or a stored copy, the skip is reported at once, as a failure that names the operation.
    await expect(withRequestScope(() => ask())).rejects.toMatchObject({ kind: "unavailable", message: expect.stringContaining("stopped answering less than a minute ago") });
    expect(callsTo("query.wikidata.org")).toBe(1);

    // After the minute, it is asked again, and a success closes the breaker.
    vi.setSystemTime(Date.parse("2026-12-20T12:00:00Z") + BREAKER_OPEN_MS + 1);
    fetchMock.mockReset();
    fetchMock.mockImplementation(async () => json({ results: { bindings: [] } }));
    await withRequestScope(() => ask(fallback));
    expect(callsTo("query.wikidata.org")).toBe(1);
    expect(fallback).toHaveBeenCalledTimes(2);
  });

  it("does not open the breaker for a source that has no second route anywhere, such as Wikipedia", async () => {
    fetchMock.mockImplementation(async () => new Response("", { status: 404 }));
    const wiki = new URL("https://en.wikipedia.org/w/api.php?action=query");
    await expect(fetchJson(wiki, { provider: "Wikipedia" })).rejects.toMatchObject({ kind: "not_found" });
    fetchMock.mockImplementation(async () => json({}));
    await fetchJson(wiki, { provider: "Wikipedia" });
    expect(callsTo("en.wikipedia.org")).toBe(2);
  });

  it("makes no new retries once the question has run 20 seconds", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: Date.parse("2026-12-20T12:00:00Z") });
    fetchMock.mockImplementation(async () => new Response("", { status: 503 }));
    const wiki = new URL("https://en.wikipedia.org/w/api.php?action=query&list=search");
    await withRequestScope(async () => {
      await expect(fetchJson(wiki, { provider: "Wikipedia" })).rejects.toMatchObject({ kind: "unavailable" });
      expect(callsTo("en.wikipedia.org")).toBe(3);
      vi.setSystemTime(Date.parse("2026-12-20T12:00:00Z") + RETRY_BUDGET_MS);
      await expect(fetchJson(new URL(`${wiki.href}&other=1`), { provider: "Wikipedia" })).rejects.toMatchObject({ kind: "unavailable" });
      expect(callsTo("en.wikipedia.org")).toBe(4);
      expect(sourceFailures()).toHaveLength(1);
    });
  });
});

describe("a fallback that fails, when a stored copy then supplies the data", () => {
  const query = new URL("https://query.wikidata.org/sparql");
  const body = "query=facts";
  const failingFallback = { name: "second route", run: () => fetchJson(new URL("https://www.wikidata.org/w/api.php?action=wbgetentities&ids=Q1"), { provider: "Wikidata", operation: "company facts (entity API)" }) };

  it("labels the answer STALE, not INCOMPLETE: nothing is missing, so the fallback's failure is not reported", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: Date.parse("2026-12-20T12:00:00Z") });
    const values = new Map<string, string>();
    const kv = { get: async (key: string) => values.get(key) ?? null, put: async (key: string, value: string) => void values.set(key, value) };
    const pending: Promise<unknown>[] = [];
    const store = { kv, waitUntil: (task: Promise<unknown>) => void pending.push(task) };
    fetchMock.mockImplementation(async () => json({ results: { bindings: [] } }));
    await withStore(store, () => withRequestScope(() => fetchJson(query, { provider: "Wikidata", operation: "company facts (SPARQL)", init: { method: "POST", body } })));
    await Promise.all(pending);
    // Two days later, both Wikidata hosts fail.
    vi.setSystemTime(Date.parse("2026-12-22T12:00:00Z"));
    clearHealth();
    fetchMock.mockImplementation(async () => new Response("", { status: 503 }));
    const result = await withStore(store, () => withRequestScope(async () => {
      await fetchJson(query, { provider: "Wikidata", operation: "company facts (SPARQL)", init: { method: "POST", body }, fallback: failingFallback });
      return { failed: sourceFailures(), stale: staleUses(), state: evidenceCompleteness("search_company", { found: 1 }).state };
    }));
    expect(result.failed).toEqual([]);
    expect(result.stale).toMatchObject([{ operation: "company facts (SPARQL)", fetched_at: "2026-12-20T12:00:00.000Z" }]);
    expect(result.state).toBe("STALE");
  });

  it("reports both failures when nothing supplies the data", async () => {
    fetchMock.mockImplementation(async () => new Response("", { status: 503 }));
    const failed = await withRequestScope(async () => {
      await expect(fetchJson(query, { provider: "Wikidata", operation: "company facts (SPARQL)", init: { method: "POST", body }, fallback: failingFallback })).rejects.toThrow();
      return sourceFailures().map(({ operation }) => operation).sort();
    });
    expect(failed).toEqual(["company facts (SPARQL)", "company facts (entity API)"]);
  });
});
