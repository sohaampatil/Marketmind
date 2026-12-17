import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clearWikidataCache } from "../src/providers/wikidata";
import { clearWikipediaCache } from "../src/providers/wikipedia";
import { clearIndustryCache } from "../src/providers/wikidata-industry";
import { findCompetitors, NOT_A_COMPANY } from "../src/tools/find-competitors";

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

  it("ignores generic types, and leaves out companies it owns", async () => {
    mockWikidata(ACME);
    const result = await findCompetitors({ company_name: "Acme" });
    expect(result.status).toBe("none_found");
    expect(companySearch()).toBe(
      "haswbstatement:P452=Q52|P31=Q51 haswbstatement:P17=Q183 -haswbstatement:P576 -haswbstatement:P749=Q1|P127=Q1|P749=Q9|P127=Q9",
    );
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
    expect(result.left_out).toContainEqual({
      name: "Famous",
      reason: "Wikipedia says it belongs to the same group as Acme.",
      source: expect.objectContaining({ source_url: "https://www.wikidata.org/wiki/Q2" }),
    });
    expect(result.potential_competitors.map(({ name }) => name)).not.toContain("Famous");
  });

  it("recognises unions and trade groups, which are not rivals", () => {
    for (const text of ["dominant metalworkers' union in Germany", "American labor union", "an industry association"]) expect(text).toMatch(NOT_A_COMPANY);
    expect("Union Bank of India is a public sector bank").not.toMatch(NOT_A_COMPANY);
  });

  it("passes on rate limit errors", async () => {
    fetchMock.mockImplementation(async () => new Response("", { status: 429 }));
    await expect(findCompetitors({ company_name: "Acme" })).rejects.toMatchObject({ kind: "rate_limited" });
  });
});
