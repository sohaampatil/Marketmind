import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clearIndustryCache } from "../src/providers/wikidata-industry";
import { clearWorldBankCache } from "../src/providers/world-bank";
import { analyseMarket } from "../src/tools/analyse-market";
import { runTool } from "../src/utils/tool-result";

// These tests use made-up replies, so they are fast and never contact the real services.
const fetchMock = vi.fn<typeof fetch>();
const json = (data: unknown) => new Response(JSON.stringify(data));
const row = (id: string, name: string, industry: string, links: string) => ({
  item: { value: `http://www.wikidata.org/entity/${id}` },
  itemLabel: { value: name },
  prop: { value: "http://www.wikidata.org/prop/direct/P452" },
  industry: { value: "http://www.wikidata.org/entity/Q10" },
  industryLabel: { value: industry },
  links: { value: links },
});

interface Replies {
  termIds?: string[];
  companyIds?: string[];
  rows?: object[];
  description?: string;
  total?: number;
  worldBank?: () => Response;
  wikidata?: () => Response;
}

/** Answers each request according to the service and type of search it is for. */
function mockServices(replies: Replies) {
  const { termIds = ["Q10"], companyIds = [], rows = [], description, total, worldBank, wikidata } = replies;
  fetchMock.mockImplementation(async (input) => {
    const url = new URL(String(input));
    if (String(input).includes("action=wbgetentities")) return json({ entities: {} });
    if (url.hostname === "api.worldbank.org") {
      return worldBank?.() ?? json([{ total: 1 }, [{ indicator: { value: "Test (%)" }, date: "2025", value: 5 }]]);
    }
    if (wikidata) return wikidata();
    if (url.hostname === "query.wikidata.org") return json({ results: { bindings: rows } });
    if (url.searchParams.get("action") === "wbsearchentities") return json({ search: termIds.map((id) => ({ id, description })) });
    const ids = url.searchParams.get("srsearch")?.includes("P297=") ? ["Q668"] : companyIds;
    return json({ query: { searchinfo: { totalhits: total ?? ids.length }, search: ids.map((title) => ({ title })) } });
  });
}

const wikidataCalls = () =>
  fetchMock.mock.calls.filter(([url]) => String(url).includes("www.wikidata.org") && !String(url).includes("wbgetentities"));

beforeEach(() => {
  clearIndustryCache();
  clearWorldBankCache();
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("analyse_market", () => {
  it("combines both sources, ranks companies and cites everything", async () => {
    mockServices({
      companyIds: ["Q1", "Q2", "Q3"],
      rows: [
        row("Q1", "Small Co", "software", "1"),
        row("Q2", "Big Co", "software", "40"),
        row("Q2", "Big Co", "software industry", "40"),
        row("Q3", "Q3", "software", "90"),
      ],
    });
    const result = await analyseMarket({ industry: "software", country: "India" });
    expect(result.query).toMatchObject({ country: "India", country_code: "IN" });
    expect(result.economic_indicators.indicators).toHaveLength(8);

    const context = result.industry_context;
    expect(context.companies.map((c) => c.name)).toEqual(["Big Co", "Small Co"]);
    expect(context.companies[0]?.matched_industries).toEqual(["software", "software industry"]);

    const sources = [...result.economic_indicators.indicators, ...context.companies].map((entry) => entry.source);
    for (const source of sources) {
      expect(source.source_url).toMatch(/^https:\/\//);
      expect(source.source_name && source.data_type && source.evidence_status).toBeTruthy();
      expect(Number.isNaN(Date.parse(source.retrieved_at))).toBe(false);
    }
  });

  it("uses few Wikidata requests, and none when repeated", async () => {
    mockServices({ companyIds: ["Q1"], rows: [row("Q1", "A", "software", "1")] });
    await analyseMarket({ industry: "software", country: "IN" });
    expect(wikidataCalls()).toHaveLength(5);
    await analyseMarket({ industry: "Software", country: "India" });
    expect(wikidataCalls()).toHaveLength(5);
  });

  it("searches by type only for kinds of organisation, not for products", async () => {
    const searchFor = async (industry: string, description: string) => {
      mockServices({ companyIds: ["Q1"], rows: [row("Q1", "A", industry, "1")], description });
      await analyseMarket({ industry, country: "IN" });
      return String(wikidataCalls().at(-1)?.[0]);
    };
    expect(await searchFor("airline", "company that provides air transport")).toContain("P31%3DQ10");
    expect(await searchFor("software", "executable component of a computer")).not.toContain("P31%3D");
  });

  it("keeps only companies whose main country matches, and warns that some may have closed", async () => {
    mockServices({ companyIds: ["Q1"], rows: [row("Q1", "A", "airline", "1")] });
    const { limitations } = await analyseMarket({ industry: "airline", country: "IN" });
    const query = fetchMock.mock.calls.find(([url]) => String(url).includes("query.wikidata.org"))?.[1]?.body;
    expect(new URLSearchParams(String(query)).get("query")).toContain("VALUES ?country { wd:Q668 } ?item wdt:P17 ?country");
    expect(limitations.join(" ")).toContain("may still have closed");
  });

  it("says when there were too many companies to rank", async () => {
    mockServices({ companyIds: ["Q1"], rows: [row("Q1", "A", "retail", "1")], total: 413 });
    const { industry_context } = await analyseMarket({ industry: "retail", country: "GB" });
    expect(industry_context).toMatchObject({ companies_listed_in_wikidata: 413, ranking_note: expect.any(String) });
  });

  it("recognises an error reported inside a successful reply", async () => {
    mockServices({ wikidata: () => json({ error: { code: "ratelimited", info: "slow down" } }) });
    const limited = await analyseMarket({ industry: "software", country: "IN" });
    expect(limited.industry_context).toMatchObject({ status: "failed", reason: expect.stringContaining("limiting") });
  });

  it("never claims a market size, trend, opportunity or answer", async () => {
    mockServices({});
    const result = await analyseMarket({ industry: "software", country: "IN", research_question: "Is it growing?" });
    expect(Object.keys(result.not_available)).toEqual(["market_size", "trends", "opportunities", "research_question"]);
  });

  it("reports no data when the industry is unknown", async () => {
    mockServices({ termIds: [] });
    const { industry_context } = await analyseMarket({ industry: "zzqxv", country: "IN" });
    expect(industry_context).toMatchObject({ status: "no_data", companies: [] });
  });

  it("keeps one source when the other fails, and says which failed", async () => {
    mockServices({ wikidata: () => new Response("", { status: 429 }) });
    const first = await analyseMarket({ industry: "software", country: "IN" });
    expect(first.industry_context).toMatchObject({ status: "failed", reason: expect.stringContaining("limiting") });
    expect(first.economic_indicators.status).toBe("found");

    clearWorldBankCache();
    mockServices({ companyIds: ["Q1"], rows: [row("Q1", "A", "x", "1")], worldBank: () => new Response("", { status: 503 }) });
    const second = await analyseMarket({ industry: "software", country: "IN" });
    expect(second.economic_indicators.status).toBe("failed");
    expect(second.industry_context.status).toBe("found");
  });

  it("reports an error when both sources fail", async () => {
    const down = () => new Response("", { status: 503 });
    mockServices({ worldBank: down, wikidata: down });
    await expect(analyseMarket({ industry: "software", country: "IN" })).rejects.toMatchObject({ kind: "unavailable" });
  });

  it("explains an unknown country without contacting any service", async () => {
    const result = await runTool("test", () => analyseMarket({ industry: "software", country: "Atlantis" }));
    expect(result).toMatchObject({ isError: true });
    expect(result.content[0]?.text).toContain("Country was not recognised");
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
