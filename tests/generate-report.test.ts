import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clearWikidataCache } from "../src/providers/wikidata";
import { clearIndustryCache } from "../src/providers/wikidata-industry";
import { clearWorldBankCache } from "../src/providers/world-bank";
import { formatNumber, generateReport, toMarkdown } from "../src/tools/generate-report";

// These tests use made-up replies, so they are fast and never contact the real services.
const fetchMock = vi.fn<typeof fetch>();
const json = (data: unknown) => new Response(JSON.stringify(data));
const entity = (id: string) => ({ value: `http://www.wikidata.org/entity/${id}` });
const prop = (id: string) => ({ value: `http://www.wikidata.org/prop/direct/${id}` });
const link = (id: string, property: string, valueId: string, label: string, iso?: string) => ({
  item: entity(id),
  prop: prop(property),
  value: entity(valueId),
  valueLabel: { value: label },
  ...(iso ? { iso: { value: iso } } : {}),
});

const FACTS = [
  link("Q1", "P31", "Q50", "business"),
  link("Q1", "P452", "Q52", "software"),
  link("Q1", "P17", "Q668", "India", "IN"),
];
const COMPANIES = [
  { item: entity("Q2"), itemLabel: { value: "Rival [x](http://evil.example)" }, prop: prop("P452"), industry: entity("Q52"), industryLabel: { value: "software" }, links: { value: "9" } },
];
const DETAILS = [
  { kind: { value: "revenue" }, value: { value: "5000000000" }, valueLabel: { value: "5000000000" }, unitLabel: { value: "Indian rupee" }, date: { value: "2012-01-01T00:00:00Z" } },
];

interface Failures {
  worldBank?: boolean;
  industrySearch?: boolean;
  everything?: boolean;
}

function mockServices(failures: Failures = {}) {
  fetchMock.mockImplementation(async (input, init) => {
    const url = new URL(String(input));
    if (failures.everything) return new Response("", { status: 503 });
    if (String(input).includes("action=wbgetentities")) return json({ entities: {} });
    if (url.hostname === "api.worldbank.org") {
      if (failures.worldBank) return new Response("", { status: 503 });
      return json([{ total: 1 }, [{ indicator: { value: "Population, total" }, date: "2025", value: 1463865525 }]]);
    }
    if (url.hostname === "query.wikidata.org") {
      const query = new URLSearchParams(String(init?.body)).get("query") ?? "";
      // The category search's second route goes through the query service. For a failed category search, it fails too.
      if (failures.industrySearch && query.includes("?item wdt:P576 ?closed")) return new Response("", { status: 429 });
      const rows = query.includes("?itemDescription") ? COMPANIES : query.includes("P2541") ? DETAILS : FACTS;
      return json({ results: { bindings: rows } });
    }
    const term = url.searchParams.get("search");
    if (term !== null) {
      if (term === "Acme") return json({ search: [{ id: "Q1", label: "Acme Ltd", description: "Indian company" }] });
      return json({ search: term.startsWith("software") ? [{ id: "Q52", description: "industry" }] : [] });
    }
    if (failures.industrySearch) return new Response("", { status: 429 });
    const id = url.searchParams.get("srsearch")?.includes("P297=") ? "Q668" : "Q2";
    return json({ query: { searchinfo: { totalhits: 1 }, search: [{ title: id }] } });
  });
}

async function generate(input: Parameters<typeof generateReport>[0]) {
  const result = await generateReport(input);
  if (result.status !== "generated") throw new Error("Expected a report");
  return result;
}

beforeEach(() => {
  clearWikidataCache();
  clearIndustryCache();
  clearWorldBankCache();
  fetchMock.mockReset();
  mockServices();
  vi.stubGlobal("fetch", fetchMock);
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("generate_research_report", () => {
  it.each([
    ["company", { research_topic: "Acme" }],
    ["market", { research_topic: "software industry", country: "India" }],
  ] as const)("writes a %s report with all ten sections and working references", async (type, input) => {
    const result = await generate(input);
    expect(result.query).toMatchObject({ report_type: type, report_type_chosen_by: "server" });
    const { report } = result;

    const numbers = new Set(report.references.map(({ number }) => number));
    const urls = report.references.map(({ source_url }) => source_url);
    expect(new Set(urls).size).toBe(urls.length);
    const statements = [
      ...report.key_findings,
      ...report.overview.statements,
      ...report.competitor_analysis.statements,
      ...report.market_observations.statements,
    ];
    expect(statements.length).toBeGreaterThan(3);
    for (const { text, references } of statements) {
      expect(references.length, text).toBeGreaterThan(0);
      for (const number of references) expect(numbers.has(number)).toBe(true);
    }

    const headings = toMarkdown(result).match(/^## \d+\./gm);
    expect(headings).toEqual(Array.from({ length: 10 }, (_, index) => `## ${index + 1}.`));
  });

  it("summarises what matters most, not just the first facts", async () => {
    const company = (await generate({ research_topic: "Acme" })).report.executive_summary.statements.map(({ text }) => text);
    expect(company).toEqual([
      expect.stringContaining("is described as"),
      expect.stringContaining("Location"),
      expect.stringContaining("Revenue"),
      expect.stringContaining("Potential competitors"),
    ]);
    const market = await generate({ research_topic: "software industry", country: "IN" });
    expect(market.report.executive_summary.warning).toBeNull();
    expect(market.title).toBe("Research report: Software industry in India");
    expect(market.report.executive_summary.statements[0]?.text).toContain("Best-known listed companies");
  });

  it("names any economic figures that did not load", async () => {
    const normal = fetchMock.getMockImplementation()!;
    fetchMock.mockImplementation(async (input, init) =>
      String(input).includes("NE.TRD.GNFS.ZS") ? new Response("", { status: 503 }) : normal(input, init),
    );
    const { report } = await generate({ research_topic: "Acme" });
    expect(report.market_observations.statements).toHaveLength(7);
    expect(report.risks_and_limitations.limitations.join()).toContain("trade share of gdp");
  });

  it("does not invent opportunities, risks or advice", async () => {
    const { report, method } = await generate({ research_topic: "Acme" });
    expect(method).toContain("No AI model");
    expect(report.potential_opportunities.status).toBe("not_assessed");
    expect(report.risks_and_limitations.business_risks).toContain("Not assessed");
    expect(report.recommendations.note).toContain("not business advice");
    expect(report.executive_summary.not_established).toContain("business model");
  });

  it("labels estimates, and recommends checking old figures", async () => {
    const result = await generate({ research_topic: "Acme" });
    expect(result.report.market_observations.statements.some((s) => s.evidence_status === "estimate")).toBe(true);
    expect(toMarkdown(result)).toContain("*(estimate)*");
    expect(toMarkdown(result)).toContain("5 billion (Indian rupee), for 2012");
    expect(result.report.recommendations.steps.join()).toContain("annual report");
  });

  it("does not let outside text add links or formatting", async () => {
    const text = toMarkdown(await generate({ research_topic: "Acme" }));
    expect(text).toContain("Rival \\[x\\](http://evil.example)");
  });

  it("keeps the rest of the report when one source fails", async () => {
    mockServices({ worldBank: true, industrySearch: true });
    const result = await generate({ research_topic: "Acme" });
    const { report } = result;
    expect(toMarkdown(result)).toContain("This report is incomplete. Nothing could be shown for: Competitor analysis, Market observations.");
    expect(report.overview.status).toBe("included");
    expect(report.market_observations).toMatchObject({ status: "not_available", note: expect.stringContaining("World Bank") });
    expect(report.competitor_analysis).toMatchObject({ status: "not_available", note: expect.stringContaining("limiting") });
  });

  it("gives an error, not an empty report, when everything fails", async () => {
    mockServices({ everything: true });
    await expect(generateReport({ research_topic: "Acme" })).rejects.toMatchObject({ kind: "unavailable" });
  });

  it("explains what to change when there is nothing to report on", async () => {
    const missing = await generateReport({ research_topic: "Nobody" });
    expect(missing.status).toBe("not_found");
    expect(toMarkdown(missing)).toContain("no report was written");
    await expect(generateReport({ research_topic: "software", report_type: "market" })).rejects.toThrow("needs a country");
    await expect(generateReport({ research_topic: "Acme", country: "Atlantis" })).rejects.toThrow("not recognised");
  });

  it("writes numbers in a readable way", () => {
    expect([3956067115771.63, 478834000000, 1463865525, 5000000, 328594, 7.5667].map(formatNumber)).toEqual([
      "3.96 trillion", "478.83 billion", "1.46 billion", "5 million", "328,594", "7.6",
    ]);
  });
});
