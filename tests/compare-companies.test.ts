import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clearWikidataCache } from "../src/providers/wikidata";
import { compareCompanies } from "../src/tools/compare-companies";
import { createServer } from "../src/server";

// These tests use made-up replies, so they are fast and never contact Wikidata.
const fetchMock = vi.fn<typeof fetch>();
const json = (data: unknown) => new Response(JSON.stringify(data));

interface Company {
  id: string;
  industries?: string[];
  employees?: [value: number, year: number];
  revenue?: [value: number, unit: string, year: number];
}

const fact = (id: string, prop: string, value: string) => ({
  item: { value: `http://www.wikidata.org/entity/${id}` },
  prop: { value: `http://www.wikidata.org/prop/direct/${prop}` },
  value: { value },
  valueLabel: { value },
});
const figure = (kind: string, value: number, unit: string, year: number) => ({
  kind: { value: kind },
  value: { value: String(value) },
  valueLabel: { value: String(value) },
  unitLabel: { value: unit },
  date: { value: `${year}-01-01T00:00:00Z` },
});

/** Companies by the name they are searched for. A name mapped to "fail" gets a rate limit error. */
function mockWikidata(companies: Record<string, Company | "fail">) {
  const byId = (text: string) =>
    Object.values(companies).find((company): company is Company => company !== "fail" && text.includes(`wd:${company.id} `));
  fetchMock.mockImplementation(async (input, init) => {
    const url = new URL(String(input));
    if (String(input).includes("action=wbgetentities")) return json({ entities: {} });
    if (url.hostname === "www.wikidata.org") {
      const name = url.searchParams.get("search") ?? "";
      const company = companies[name];
      if (company === "fail") return new Response("", { status: 429 });
      return json({ search: company ? [{ id: company.id, label: `${name} Ltd` }] : [] });
    }
    const query = new URLSearchParams(String(init?.body)).get("query") ?? "";
    const company = byId(query);
    if (!company) return json({ results: { bindings: [] } });
    const rows = query.includes("P2541")
      ? [
          ...(company.employees ? [figure("employees", company.employees[0], "1", company.employees[1])] : []),
          ...(company.revenue ? [figure("revenue", ...company.revenue)] : []),
        ]
      : [fact(company.id, "P31", "business"), ...(company.industries ?? []).map((name) => fact(company.id, "P452", name))];
    return json({ results: { bindings: rows } });
  });
}

const criterion = (result: Awaited<ReturnType<typeof compareCompanies>>, name: string) =>
  result.comparison.find((entry) => entry.criterion === name);

beforeEach(() => {
  clearWikidataCache();
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => vi.unstubAllGlobals());

describe("compare_companies", () => {
  it("puts companies side by side and finds shared industries", async () => {
    mockWikidata({ A: { id: "Q1", industries: ["software", "retail"] }, B: { id: "Q2", industries: ["software"] } });
    const result = await compareCompanies({ company_names: ["A", "B"] });
    expect(result.status).toBe("compared");
    expect(result.shared_industries).toEqual(["software"]);
    expect(criterion(result, "overview")?.companies).toMatchObject([
      { company: "A Ltd", status: "found", sources: expect.any(Array) },
      { company: "B Ltd", status: "found", sources: expect.any(Array) },
    ]);
  });

  it("never invents prices, strengths or a winner", async () => {
    mockWikidata({ A: { id: "Q1" }, B: { id: "Q2" } });
    const result = await compareCompanies({ company_names: ["A", "B"] });
    expect(criterion(result, "pricing")).toMatchObject({ status: "unknown" });
    expect(criterion(result, "strengths_and_weaknesses")).toMatchObject({ status: "unknown" });
    expect(result.missing_information.for_every_company).toEqual(["pricing", "strengths_and_weaknesses"]);
    expect(result.missing_information.by_company[0]?.unknown).toContain("revenue");
  });

  it("warns when figures cannot be compared fairly", async () => {
    mockWikidata({
      A: { id: "Q1", employees: [10, 2025], revenue: [5, "Indian rupee", 2025] },
      B: { id: "Q2", employees: [20, 2025], revenue: [6, "euro", 2020] },
    });
    const result = await compareCompanies({ company_names: ["A", "B"], comparison_criteria: ["employees", "revenue"] });
    expect(criterion(result, "employees")?.warnings).toEqual([]);
    const warnings = criterion(result, "revenue")?.warnings?.join(" ");
    expect(warnings).toContain("different or unknown years");
    expect(warnings).toContain("different currencies");
  });

  it("warns when a company has no figure", async () => {
    mockWikidata({ A: { id: "Q1", employees: [10, 2025] }, B: { id: "Q2" } });
    const result = await compareCompanies({ company_names: ["A", "B"], comparison_criteria: ["employees"] });
    expect(result.comparison).toHaveLength(1);
    expect(criterion(result, "employees")?.warnings?.[0]).toContain("incomplete");
  });

  it("keeps going when one company fails, is missing or is a repeat", async () => {
    mockWikidata({ A: { id: "Q1" }, B: { id: "Q2" }, Alias: { id: "Q1" }, Busy: "fail" });
    const result = await compareCompanies({ company_names: ["A", "B", "Alias", "Busy", "Nobody"] });
    expect(result.companies.map(({ name }) => name)).toEqual(["A Ltd", "B Ltd"]);
    expect(result.not_compared).toMatchObject([
      { company_name: "Alias", reason: expect.stringContaining("same Wikidata entry") },
      { company_name: "Busy", reason: expect.stringContaining("limiting") },
      { company_name: "Nobody", reason: expect.stringContaining("Not found") },
    ]);
  });

  it("does not compare a single company", async () => {
    mockWikidata({ A: { id: "Q1" } });
    const result = await compareCompanies({ company_names: ["A", "Nobody"] });
    expect(result).toMatchObject({ status: "not_enough_companies", comparison: [] });
  });

  it("reports an error when every lookup fails", async () => {
    mockWikidata({ A: "fail", B: "fail" });
    await expect(compareCompanies({ company_names: ["A", "B"] })).rejects.toMatchObject({ kind: "rate_limited" });
  });

  it("can be added to the server with all the other tools", () => {
    expect(() => createServer()).not.toThrow();
  });
});
