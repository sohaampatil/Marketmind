import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getTrade } from "../src/data-sources/comtrade";
import { getEconomy } from "../src/data-sources/economy";
import { findIndustry } from "../src/data-sources/industries";
import { clearDataCache } from "../src/data-sources/load";
import { getWorldBankFigures } from "../src/data-sources/world-bank";
import { clearWorldBankCache } from "../src/providers/world-bank";
import { understand } from "../src/research/plan";
import { research } from "../src/research/research";
import { createServer } from "../src/server";
import { withRequestScope } from "../src/utils/request-scope";

// Made-up replies in the shape that each real source uses.
const YEAR = new Date().getUTCFullYear();
const imf = (values: Record<string, Record<string, number>>) => ({
  data: {
    dataSets: [
      {
        series: Object.fromEntries(
          Object.values(values).map((years, index) => [
            `0:${index}:0`,
            { attributes: [], observations: Object.fromEntries(Object.values(years).map((value, at) => [String(at), [String(value)]])) },
          ]),
        ),
      },
    ],
    structures: [
      {
        dimensions: {
          series: [{ id: "COUNTRY", values: [{ id: "X" }] }, { id: "INDICATOR", values: Object.keys(values).map((id) => ({ id })) }],
          observation: [{ values: Object.keys(Object.values(values)[0] ?? {}).map((value) => ({ value })) }],
        },
        attributes: { series: [] },
      },
    ],
  },
});
const worldBank = (value: number, date: string) => [{ total: 1 }, [{ indicator: { value: "Inflation (annual %)" }, date, value }]];

type Reply = (url: URL) => unknown;
const replies = new Map<string, Reply>();
const asked: URL[] = [];

beforeEach(() => {
  clearDataCache();
  clearWorldBankCache();
  replies.clear();
  asked.length = 0;
  vi.stubGlobal("fetch", async (url: URL) => {
    asked.push(url);
    const reply = replies.get(url.hostname)?.(url);
    return reply === undefined ? new Response("", { status: 400 }) : Response.json(reply);
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
});

describe("fallbacks", () => {
  it("uses the IMF when the World Bank does not answer, and says so", async () => {
    replies.set("api.imf.org", () => imf({ PCPIPCH: { "2023": 5.5, "2024": 4.5 } }));
    const { values, failed } = await getEconomy("IN");
    expect(values).toHaveLength(1);
    expect(values[0]).toMatchObject({ key: "inflation", value: 4.5, year: 2024, source: { source_name: "IMF World Economic Outlook" } });
    expect(values[0]?.notes.join()).toContain("World Bank did not answer");
    expect(failed).toContain("internet_users");
  });

  it("fails only if neither answers", async () => {
    await expect(getEconomy("IN")).rejects.toThrow("World Bank");
  });

  it("looks further back when a country reports its trade late", async () => {
    replies.set("comtradeapi.un.org", (url) => {
      const year = Number(url.searchParams.get("period"));
      return { data: year === YEAR - 3 ? [{ refYear: year, flowCode: "M", cmdCode: "33", partnerCode: 0, primaryValue: 4_618_688_821 }] : [] };
    });
    const figures = await getTrade("AE", "United Arab Emirates", findIndustry("perfume")!);
    expect(figures).toMatchObject([{ metric: "imports", period: String(YEAR - 3), value: 4_618_688_821 }]);
    // The source asks for a gap of about three seconds between requests.
  }, 20_000);
});

describe("the year that was asked about", () => {
  it("asks the World Bank for that year, and not the latest", async () => {
    replies.set("api.worldbank.org", (url) => worldBank(6.9, url.searchParams.get("date") ?? "2025"));
    const { figures } = await getWorldBankFigures("DE", "Germany", ["inflation"], { from: 2022, to: 2022 });
    expect(asked[0]?.searchParams.get("date")).toBe("2022");
    expect(figures).toMatchObject([{ period: "2022", value: 6.9 }]);
  });

  it("asks once for a recent year, and tries the latest figure only if that fails", async () => {
    const year = String(YEAR - 2);
    replies.set("api.worldbank.org", (url) => worldBank(4.1, url.searchParams.get("date") ?? year));
    const { figures } = await getWorldBankFigures("FR", "France", ["inflation"], { from: YEAR - 2, to: YEAR - 2 });
    expect(asked).toHaveLength(1);
    expect(figures).toMatchObject([{ period: year, value: 4.1 }]);

    asked.length = 0;
    clearWorldBankCache();
    // The request for the year fails, and the latest figure happens to be for that year.
    replies.set("api.worldbank.org", (url) => (url.searchParams.has("date") ? new Response("", { status: 500 }) : worldBank(4.2, year)));
    const fallback = await getWorldBankFigures("IT", "Italy", ["inflation"], { from: YEAR - 2, to: YEAR - 2 });
    expect(fallback.figures).toMatchObject([{ period: year, value: 4.2 }]);
    expect(asked.some((url) => url.searchParams.get("mrnev") === "1")).toBe(true);
  });

  it("gives the latest figures when asked about the future, and says so", () => {
    const result = understand({ question: `What will retail in India be worth in ${YEAR + 9}?` });
    expect(result.period).toBeNull();
    expect(result.notes.join()).toContain("no figures for");
  });
});

describe("research", () => {
  const run = (question: string) => withRequestScope(() => research({ question, country: "Germany" }));

  it("gives the national inflation rate and explains the European index", async () => {
    replies.set("api.imf.org", () => imf({ PCPIPCH: { "2022": 8.67 } }));
    replies.set("api.worldbank.org", (url) => (url.pathname.includes("CPI") ? worldBank(6.87, "2022") : [{ total: 0 }, null]));
    const result = await run("What was inflation in 2022?");
    const claim = result.claims.find(({ figure }) => figure?.metric === "inflation");
    expect(claim).toMatchObject({ verification: "PARTIALLY_VERIFIED", figure: { value: 6.87 } });
    expect(claim?.notes.join()).toMatch(/8\.67%.*harmonised/);
  });

  it("shows a conflict with both figures and explains it", async () => {
    replies.set("api.imf.org", () => imf({ PCPIPCH: { "2022": 12.67 } }));
    replies.set("api.worldbank.org", (url) => (url.pathname.includes("CPI") ? worldBank(6.87, "2022") : [{ total: 0 }, null]));
    const result = await run("What was inflation in 2022?");
    const claim = result.claims.find(({ figure }) => figure?.metric === "inflation");
    expect(claim).toMatchObject({ verification: "CONFLICTING", claim: expect.stringMatching(/6\.87%.*12\.67%/) });
    expect(claim?.notes.join()).toContain("price indexes");
    expect(result.conflicts).toHaveLength(1);
  });

  it("invents nothing when every source fails", async () => {
    const result = await run("How big is the retail market?");
    expect(result).toMatchObject({ status: "insufficient_evidence", claims: [], calculations: [] });
    expect(result.not_available.map(({ item }) => item)).toContain("Market size");
    expect(result.plan.sources_failed.length).toBeGreaterThan(2);
  });

  it("answers about an industry without a country, and says that figures need one", async () => {
    replies.set("api.openalex.org", () => ({
      results: [{ id: "https://openalex.org/W1", title: "Battery ageing in electric vehicles", doi: "https://doi.org/10.1/x", publication_date: "2024-01-01", cited_by_count: 5, primary_location: null }],
    }));
    const result = await withRequestScope(() => research({ question: "Recent academic papers and news about electric vehicles" }));
    expect(result.understood_as).toMatchObject({ company: null, country: null, industry: "Electric vehicles" });
    expect(result.further_reading.papers.map(({ title }) => title)).toEqual(["Battery ageing in electric vehicles"]);
    // Nothing is claimed from the papers, and "Recent" is not reported as an unknown company.
    expect(result.claims).toEqual([]);
    expect(result.not_available.map(({ item }) => item)).toEqual(["Figures for electric vehicles"]);
  });

  it("asks for a company or country when it has neither", async () => {
    await expect(withRequestScope(() => research({ question: "how is business these days?" }))).rejects.toThrow("Add one");
  });
});

describe("server", () => {
  it("can be created with every tool", () => {
    expect(() => createServer()).not.toThrow();
  });
});

describe("data kept in memory", () => {
  it("keeps the time it was really fetched, and says that it was reused", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      replies.set("api.imf.org", () => imf({ PCPIPCH: { "2022": 6.9 } }));
      replies.set("api.worldbank.org", () => [{ total: 0 }, null]);
      const ask = () => withRequestScope(() => research({ question: "What was inflation in 2022?", country: "Germany" }));
      const first = await ask();
      const fetchedAt = first.claims.find(({ figure }) => figure?.metric === "inflation")?.retrieved_at;
      vi.setSystemTime(Date.now() + 60 * 60 * 1000);
      const again = await ask();
      const reused = again.claims.find(({ figure }) => figure?.metric === "inflation");
      expect(reused?.retrieved_at).toBe(fetchedAt);
      expect(again.limitations.join()).toContain("not asked again");
      expect(first.limitations.join()).not.toContain("not asked again");
    } finally {
      vi.useRealTimers();
    }
  });
});
