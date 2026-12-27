import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clearWikidataCache } from "../src/providers/wikidata";
import { clearWikipediaCache } from "../src/providers/wikipedia";
import { clearIndustryCache } from "../src/providers/wikidata-industry";
import { findCompetitors, NOT_A_COMPANY } from "../src/tools/find-competitors";
import { noteFailure, withRequestScope } from "../src/utils/request-scope";
import { withStore } from "../src/utils/store";

// These tests use made-up replies, so they are fast and never contact Wikidata.
const fetchMock = vi.fn<typeof fetch>();
const json = (data: unknown) => new Response(JSON.stringify(data));
const entity = (id: string) => ({ value: `http://www.wikidata.org/entity/${id}` });

/** A fact whose value is another Wikidata entry, such as an industry. */
const link = (id: string, prop: string, valueId: string, label: string) => ({
  item: entity(id),
  prop: { value: `http://www.wikidata.org/prop/direct/${prop}` },
  value: entity(valueId),
  valueLabel: { value: label },
});
const listed = (id: string, name: string, industry: string, links: number) => ({
  prop: { value: `http://www.wikidata.org/prop/direct/${industry === "airline" ? "P31" : "P452"}` },
  industry: entity(industry === "airline" ? "Q51" : "Q52"),
  item: entity(id),
  itemLabel: { value: name },
  industryLabel: { value: industry },
  links: { value: String(links) },
});

const ACME = [
  link("Q1", "P31", "Q50", "public company"),
  link("Q1", "P31", "Q53", "website"),
  link("Q1", "P31", "Q51", "airline"),
  link("Q1", "P355", "Q8", "Hidden Subsidiary"),
  link("Q1", "P452", "Q52", "aviation"),
  link("Q1", "P17", "Q183", "Germany"),
  link("Q1", "P749", "Q9", "Acme Group"),
];

function mockWikidata(facts: object[], companies: object[] = [], found = ["Q1", "Q2", "Q3", "Q4", "Q7", "Q8", "Q9"]) {
  fetchMock.mockImplementation(async (input, init) => {
    const url = new URL(String(input));
    if (String(input).includes("action=wbgetentities")) return json({ entities: {} });
    if (url.hostname === "query.wikidata.org") {
      const isCompanyList = new URLSearchParams(String(init?.body)).get("query")?.includes("?itemDescription");
      return json({ results: { bindings: isCompanyList ? companies : facts } });
    }
    if (url.searchParams.get("action") === "wbsearchentities") {
      const isName = url.searchParams.get("search") === "Acme";
      return json({ search: isName ? [{ id: "Q1", label: "Acme" }] : [{ id: "Q70", description: "industry" }] });
    }
    if (url.hostname === "en.wikipedia.org") return json({});
    const ids = url.searchParams.get("srsearch")?.includes("P297=") ? ["Q668"] : found;
    return json({ query: { searchinfo: { totalhits: ids.length }, search: ids.map((title) => ({ title })) } });
  });
}

const companySearch = () =>
  fetchMock.mock.calls
    .map(([url]) => new URL(String(url)).searchParams.get("srsearch") ?? "")
    .filter((text) => text.includes("P452=") || text.includes("P31="))
    .at(-1);

beforeEach(() => {
  clearWikidataCache();
  clearIndustryCache();
  clearWikipediaCache();
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => vi.unstubAllGlobals());

describe("find_competitors", () => {
  it("explains, cites and cautiously rates each potential competitor", async () => {
    mockWikidata(ACME, [
      listed("Q2", "Famous", "airline", 90),
      listed("Q3", "Closer Match", "airline", 5),
      listed("Q3", "Closer Match", "aviation", 5),
      listed("Q4", "Big Airport", "aviation", 95),
      listed("Q4", "Big Airport", "freight", 95),
      listed("Q7", "Acme Cargo", "airline", 60),
      listed("Q8", "Hidden Subsidiary", "airline", 60),
      listed("Q9", "Acme Group", "aviation", 99),
      listed("Q1", "Acme", "airline", 99),
    ]);
    const result = await findCompetitors({ company_name: "Acme" });
    expect(result.status).toBe("found");
    // Acme, its parent, its subsidiary and "Acme Cargo" are left out. The airport is not an airline, so it comes last.
    expect(result.potential_competitors.map((c) => [c.name, c.confidence])).toEqual([
      ["Closer Match", "low"],
      ["Famous", "low"],
      ["Big Airport", "low"],
    ]);
    const first = result.potential_competitors[0];
    expect(first?.reason).toBe('Wikidata lists both companies under "airline", "aviation". Country: Germany.');
    expect(first?.relationship).toBe("potential_competitor");
    for (const { source } of result.potential_competitors) {
      expect(source.source_url).toMatch(/^https:\/\/www\.wikidata\.org\/wiki\/Q\d+$/);
      expect(Number.isNaN(Date.parse(source.retrieved_at))).toBe(false);
    }
  });

  it("sends nothing to Wikidata when the same search is repeated", async () => {
    mockWikidata(ACME, [listed("Q2", "Famous", "airline", 90)]);
    const first = await findCompetitors({ company_name: "Acme" });
    const requests = fetchMock.mock.calls.length;
    expect(await findCompetitors({ company_name: "Acme" })).toEqual(first);
    expect(fetchMock).toHaveBeenCalledTimes(requests);
  });

  it("ignores generic types, and leaves out companies it owns, each with the reason", async () => {
    mockWikidata(ACME, [
      listed("Q7", "Acme Cargo", "airline", 60),
      listed("Q8", "Hidden Subsidiary", "airline", 60),
      listed("Q9", "Acme Group", "aviation", 99),
      listed("Q1", "Acme", "airline", 99),
    ]);
    const result = await findCompetitors({ company_name: "Acme" });
    expect(result.status).toBe("none_found");
    // The search no longer drops owned companies unseen (the search index also matches past and minority owners):
    // they come back, and are left out with the reason.
    expect(companySearch()).toBe("haswbstatement:P452=Q52|P31=Q51 haswbstatement:P17=Q183 -haswbstatement:P576");
    const acmeEntry = "https://www.wikidata.org/wiki/Q1";
    expect((result.left_out ?? [])).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ wikidata_id: "Q8", name: "Hidden Subsidiary", reason: expect.stringContaining("Acme: subsidiary (P355) Hidden Subsidiary, share not stated; Hidden Subsidiary's own entry neither confirms nor contradicts it"), source: expect.objectContaining({ source_url: acmeEntry }) }),
        expect.objectContaining({ wikidata_id: "Q9", name: "Acme Group", reason: "Wikidata lists it as a parent organisation (P749) of Acme.", source: expect.objectContaining({ source_url: acmeEntry }) }),
        expect.objectContaining({ wikidata_id: "Q7", name: "Acme Cargo", reason: "Its name begins with Acme's name, so it is taken to be part of the same company." }),
      ]),
    );
    // The company itself is not a competitor left out: it is the company asked about.
    expect((result.left_out ?? []).map(({ name }) => name)).not.toContain("Acme");
  });

  it("uses the industry and country given, with low confidence", async () => {
    mockWikidata(ACME, [listed("Q2", "Other", "delivery", 3), listed("Q2", "Other", "delivery company", 3)]);
    const result = await findCompetitors({ company_name: "Acme", industry: "delivery", country: "India" });
    expect(companySearch()).toContain("P452=Q70");
    expect(companySearch()).toContain("P17=Q668");
    expect(result.potential_competitors[0]).toMatchObject({ confidence: "low", reason: expect.stringContaining("Country: India") });
  });

  it("asks for an industry when Wikidata lists none", async () => {
    mockWikidata([link("Q1", "P31", "Q50", "public company"), link("Q1", "P31", "Q53", "website")]);
    const result = await findCompetitors({ company_name: "Acme" });
    expect(result).toMatchObject({ status: "industry_unknown", potential_competitors: [] });
    expect(result.limitations[0]).toContain("Add an industry");
  });

  it("says when the company is not found or the country is not recognised", async () => {
    mockWikidata([]);
    expect(await findCompetitors({ company_name: "Acme" })).toMatchObject({ status: "company_not_found" });
    await expect(findCompetitors({ company_name: "Acme", country: "Atlantis" })).rejects.toThrow("not recognised");
  });

  it("leaves out the owner even if the owner has no Wikipedia article", async () => {
    mockWikidata(ACME, [listed("Q2", "Famous", "airline", 90), listed("Q3", "Closer Match", "airline", 5)]);
    const wikidata = fetchMock.getMockImplementation()!;
    fetchMock.mockImplementation(async (input, init) => {
      const url = new URL(String(input));
      if (url.searchParams.get("action") === "wbgetentities") return json({ entities: { Q1: { sitelinks: { enwiki: { title: "Acme" } } } } });
      if (url.searchParams.get("prop") === "extracts")
        return json({ query: { pages: [{ title: "Acme", extract: "Acme is a German airline owned by Famous." }] } });
      return wikidata(input, init);
    });
    const result = await findCompetitors({ company_name: "Acme" });
    expect((result.left_out ?? [])).toContainEqual({
      name: "Famous",
      wikidata_id: "Q2",
      reason: "Wikipedia says it belongs to the same group as Acme.",
      source: expect.objectContaining({ source_url: "https://www.wikidata.org/wiki/Q2" }),
    });
    expect(result.potential_competitors.map(({ name }) => name)).not.toContain("Famous");
  });

  it("recognises unions and trade groups, which are not rivals", () => {
    for (const text of ["dominant metalworkers' union in Germany", "American labor union", "an industry association"]) expect(text).toMatch(NOT_A_COMPANY);
    expect("Union Bank of India is a public sector bank").not.toMatch(NOT_A_COMPANY);
  });

  // Regression (21 December 2026): BASe Airlines was dropped from Wizz Air's candidates, unseen, because its summary
  // names the airport it flies from. Airports are now recognised from the short description only.
  it("does not take an airline for an airport because its summary names its home airport", () => {
    const summary = "Hungarian airline BASe Airlines Zrt., formerly also named Budapest Aircraft Service, is a Hungarian regional airline based at Budapest Ferenc Liszt International Airport in Budapest.";
    expect(summary).not.toMatch(NOT_A_COMPANY);
  });

  it("passes on rate limit errors", async () => {
    fetchMock.mockImplementation(async () => new Response("", { status: 429 }));
    await expect(findCompetitors({ company_name: "Acme" })).rejects.toMatchObject({ kind: "rate_limited" });
  });
});

describe("find_competitors: ranking and changes between answers (mocked)", () => {
  /** An in-memory stand-in for Cloudflare KV. */
  const fakeKv = () => {
    const values = new Map<string, string>();
    return { values, get: async (key: string) => values.get(key) ?? null, put: async (key: string, value: string) => void values.set(key, value) };
  };
  const ask = async (kv: ReturnType<typeof fakeKv>) => {
    const pending: Promise<unknown>[] = [];
    const result = await withStore({ kv, waitUntil: (work) => void pending.push(work) }, () => withRequestScope(() => findCompetitors({ company_name: "Acme" })));
    await Promise.all(pending);
    return result;
  };
  const companies = (famousLinks: number) => [
    listed("Q2", "Famous", "airline", famousLinks),
    listed("Q3", "Closer Match", "airline", 5),
    listed("Q3", "Closer Match", "aviation", 5),
    listed("Q4", "Big Airport", "aviation", 95),
  ];
  const fresh = () => {
    clearWikidataCache();
    clearIndustryCache();
    clearWikipediaCache();
  };

  it("gives every entry its rank and the signals behind it, and states the method", async () => {
    mockWikidata(ACME, companies(90));
    const result = await findCompetitors({ company_name: "Acme" });
    expect(result.ranking_method).toContain("ordered by Wikidata id");
    expect(result.potential_competitors.map(({ rank, name }) => [rank, name])).toEqual([[1, "Closer Match"], [2, "Famous"], [3, "Big Airport"]]);
    expect(result.potential_competitors[1]!.ranking_signals).toEqual({
      score: 3.38, stated_competitor: false, similar_article_rank: null, shared_activities: 0, shared_categories: 1,
      same_type: true, same_service: false, article_links: 0, same_country: true, same_region: true, linked_pages: 90,
    });
    const scores = result.potential_competitors.map(({ ranking_signals }) => ranking_signals.score as number);
    expect([...scores].sort((a, b) => b - a)).toEqual(scores);
  });

  it("gives identical entries, order and fingerprints when the same source data is read five times", async () => {
    const kv = fakeKv();
    const runs = [];
    for (let run = 0; run < 5; run += 1) {
      fresh();
      mockWikidata(ACME, companies(90));
      runs.push(await ask(kv));
    }
    const lists = runs.map((result) => result.potential_competitors.map(({ wikidata_id, rank, ranking_signals }) => ({ wikidata_id, rank, ranking_signals })));
    for (const list of lists) expect(list).toEqual(lists[0]);
    const ids = lists[0]!.map(({ wikidata_id }) => wikidata_id);
    expect(new Set(ids).size).toBe(ids.length);
    const prints = runs.map((result) => result.source_snapshot!.map(({ source, fingerprint }) => `${source}:${fingerprint}`));
    for (const print of prints) expect(print).toEqual(prints[0]);
    expect(runs[0]!.changes_since_previous_answer!.verdict).toBe("first_answer");
    for (const result of runs.slice(1)) expect(result.changes_since_previous_answer).toMatchObject({ verdict: "no_change", changed_sources: [], duplicates: [] });
  });

  it("names the source that changed, and the signal that moved an entry, when the source data changes", async () => {
    const kv = fakeKv();
    vi.useFakeTimers({ now: new Date("2026-12-19T10:00:00Z"), toFake: ["Date"] });
    mockWikidata(ACME, companies(90));
    await ask(kv);
    fresh();
    // A day later the stored Wikidata replies are no longer used, and Wikidata now lists many more pages linked to Famous.
    vi.setSystemTime(new Date("2026-12-20T11:00:00Z"));
    mockWikidata(ACME, companies(2000));
    const result = await ask(kv);
    vi.useRealTimers();
    expect(result.potential_competitors.map(({ name }) => name)).toEqual(["Famous", "Closer Match", "Big Airport"]);
    expect(result.changes_since_previous_answer).toMatchObject({
      verdict: "source_changed",
      changed_sources: ["Wikidata: category search"],
      entries_moved: [
        { name: "Famous", wikidata_id: "Q2", previous_rank: 2, rank: 1 },
        { name: "Closer Match", wikidata_id: "Q3", previous_rank: 1, rank: 2 },
      ],
      signal_changes: [{ name: "Famous", wikidata_id: "Q2", signal: "linked_pages", before: 90, after: 2000 }],
    });
  });

  it("does not compare or keep a list built while a source failed", async () => {
    const kv = fakeKv();
    mockWikidata(ACME, companies(90));
    const result = await withStore({ kv, waitUntil: () => {} }, () =>
      withRequestScope(async () => {
        noteFailure({ provider: "Wikipedia", operation: "similar-article search", failure: "timeout", message: "x" });
        return findCompetitors({ company_name: "Acme" });
      }),
    );
    expect(result.changes_since_previous_answer!.verdict).toBe("not_comparable");
    expect([...kv.values.keys()].filter((key) => key.startsWith("snapshot:"))).toEqual([]);
  });
});
