import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clearWikidataCache } from "../src/providers/wikidata";
import { analyseCompany } from "../src/tools/analyse-company";
import { websiteHost, websiteSchema } from "../src/utils/validation";

// These tests use made-up replies, so they are fast and never contact Wikidata.
const fetchMock = vi.fn<typeof fetch>();
const json = (data: unknown) => new Response(JSON.stringify(data));
const THIS_YEAR = new Date().getUTCFullYear();

const fact = (id: string, prop: string, value: string, iso?: string) => ({
  item: { value: `http://www.wikidata.org/entity/${id}` },
  prop: { value: `http://www.wikidata.org/prop/direct/${prop}` },
  value: { value },
  valueLabel: { value },
  ...(iso ? { iso: { value: iso } } : {}),
});
const detail = (kind: string, value: string, unit?: string, date?: string) => ({
  kind: { value: kind },
  value: { value },
  valueLabel: { value },
  ...(unit ? { unitLabel: { value: unit } } : {}),
  ...(date ? { date: { value: date } } : {}),
});

const FACTS = [
  fact("Q1", "P31", "business"),
  fact("Q1", "P17", "India", "IN"),
  fact("Q1", "P452", "software"),
  fact("Q1", "P856", "https://www.acme.in/"),
  fact("Q1", "P414", "Nasdaq"),
  fact("Q2", "P31", "business"),
  fact("Q2", "P17", "France", "FR"),
  fact("Q2", "P856", "https://acme.example.fr/"),
];

function mockWikidata(facts: object[], details: object[] | Response = []) {
  fetchMock.mockImplementation(async (input, init) => {
    if (String(input).includes("action=wbgetentities")) return json({ entities: {} });
    if (!String(input).includes("query.wikidata.org")) {
      return json({ search: [{ id: "Q1", label: "Acme India", description: "Indian company" }, { id: "Q2", label: "Acme France" }] });
    }
    const isDetails = new URLSearchParams(String(init?.body)).get("query")?.includes("P2541");
    if (isDetails && details instanceof Response) return details;
    return json({ results: { bindings: isDetails ? details : facts } });
  });
}

async function analyse(input: Parameters<typeof analyseCompany>[0]) {
  const result = await analyseCompany(input);
  if (!("profile" in result) || !result.profile) throw new Error("Expected a profile");
  return result;
}

beforeEach(() => {
  clearWikidataCache();
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => vi.unstubAllGlobals());

describe("analyse_company", () => {
  it("links each section to the exact statements behind it", async () => {
    mockWikidata(FACTS, [detail("area", "Asia")]);
    const { profile } = await analyse({ company_name: "Acme" });
    expect(profile.business_overview).toMatchObject({ status: "found", data: { industries: ["software"] } });
    const urls = "sources" in profile.geographic_presence ? profile.geographic_presence.sources.map((s) => s.source_url) : [];
    // No headquarters is listed, so P159 must not be cited.
    expect(urls).toEqual(["https://www.wikidata.org/wiki/Q1#P17", "https://www.wikidata.org/wiki/Q1#P2541"]);
    expect(profile.market_positioning.observations[0]).toMatchObject({ observation: expect.stringContaining("Nasdaq") });
  });

  it("marks anything without evidence as unknown", async () => {
    mockWikidata(FACTS);
    const { profile, unknown_information } = await analyse({ company_name: "Acme" });
    expect(profile.business_model.status).toBe("unknown");
    expect(profile.target_customers.status).toBe("unknown");
    expect(unknown_information).toEqual([
      "products_and_services", "business_model", "target_customers", "group_structure", "employees", "revenue",
    ]);
  });

  it("uses the newest figure, with its year and currency, and warns about old or undated ones", async () => {
    mockWikidata(FACTS, [
      detail("employees", "100", "1", "2009-01-01T00:00:00Z"),
      detail("employees", "300", "1", `${THIS_YEAR - 1}-03-31T00:00:00Z`),
      detail("employees", "999", "1"),
      detail("revenue", "5000000", "Indian rupee", "2012-01-01T00:00:00Z"),
    ]);
    const { profile } = await analyse({ company_name: "Acme" });
    expect(profile.employees).toMatchObject({ data: { value: 300, unit: null, year: THIS_YEAR - 1 }, notes: [] });
    expect(profile.revenue).toMatchObject({
      data: { value: 5000000, unit: "Indian rupee", year: 2012 },
      notes: [expect.stringContaining("2012")],
    });

    clearWikidataCache();
    mockWikidata(FACTS, [detail("employees", "999", "1")]);
    const undated = await analyse({ company_name: "Acme" });
    expect(undated.profile.employees).toMatchObject({ notes: [expect.stringContaining("which year")] });
  });

  it("uses the website or country to pick the right company, and never opens the website", async () => {
    mockWikidata(FACTS);
    expect((await analyse({ company_name: "Acme", website: "acme.example.fr/about" })).company).toMatchObject({
      name: "Acme France",
      matched_by: "name_and_website",
    });
    expect((await analyse({ company_name: "Acme", country: "France" })).company.name).toBe("Acme France");
    const wrong = await analyse({ company_name: "Acme", website: "other.com" });
    expect(wrong.limitations.join()).toContain("does not match");
    // Only the encyclopedias are asked: Wikipedia too, because no entry is called exactly "Acme".
    for (const [url] of fetchMock.mock.calls) expect(new URL(String(url)).hostname).toMatch(/^(www|query)\.wikidata\.org$|^en\.wikipedia\.org$/);
  });

  it("keeps the profile when the extra details fail, and does not call them missing", async () => {
    mockWikidata(FACTS, new Response("", { status: 503 }));
    const { profile, limitations } = await analyse({ company_name: "Acme" });
    expect(profile.business_overview.status).toBe("found");
    expect(profile.employees).toMatchObject({ status: "unknown", reason: expect.stringContaining("HTTP 503") });
    expect(limitations.join()).toContain("could not be loaded");
  });

  it("says when no company matches", async () => {
    mockWikidata(FACTS);
    expect(await analyseCompany({ company_name: "Acme", country: "Japan" })).toMatchObject({ status: "company_not_found" });
  });

  it("only accepts normal public websites", () => {
    expect(websiteHost("https://www.TCS.com/about")).toBe("tcs.com");
    expect(websiteHost("tcs.com")).toBe("tcs.com");
    for (const bad of ["", "localhost", "http://127.0.0.1", "javascript:alert(1)", "ftp://tcs.com", "http://[::1]/", "not a site"]) {
      expect(websiteSchema.safeParse(bad).success).toBe(false);
    }
  });
});
