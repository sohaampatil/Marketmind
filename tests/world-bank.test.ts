import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clearHealth } from "../src/data-sources/health";
import { clearWorldBankCache, getCountryIndicators, INDICATORS } from "../src/providers/world-bank";
import { resolveCountryCode } from "../src/utils/country";

// These tests use made-up replies, so they are fast and never contact the World Bank.
const fetchMock = vi.fn<typeof fetch>();
const json = (data: unknown) => new Response(JSON.stringify(data));
const reply = (value: number | null, date = String(new Date().getUTCFullYear() - 1)) =>
  json([{ total: 1 }, [{ indicator: { value: "Test indicator (%)" }, date, value }]]);

beforeEach(() => {
  clearWorldBankCache();
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => vi.unstubAllGlobals());

describe("World Bank provider", () => {
  it("returns every indicator with a complete citation", async () => {
    fetchMock.mockImplementation(async () => reply(4.2));
    const { values, noData, failed } = await getCountryIndicators("IN");
    expect(values.map((v) => v.key)).toEqual(INDICATORS.map((i) => i.key));
    expect([...noData, ...failed]).toEqual([]);
    for (const { source, value, notes } of values) {
      expect(value).toBe(4.2);
      expect(notes).toEqual([]);
      expect(source.source_url).toMatch(/^https:\/\/data\.worldbank\.org\/indicator\/[A-Z.]+\?locations=IN$/);
      expect(Number.isNaN(Date.parse(source.retrieved_at))).toBe(false);
      expect(source.attribution).toContain("The World Bank:");
      expect(source.attribution).toContain("CC BY 4.0");
    }
    expect(values.find((v) => v.key === "unemployment")?.source.evidence_status).toBe("estimate");
  });

  it("keeps zero as a real value and warns about old figures", async () => {
    fetchMock.mockImplementation(async () => reply(0, "2011"));
    const { values } = await getCountryIndicators("ER");
    expect(values[0]).toMatchObject({ value: 0, year: 2011 });
    expect(values[0]?.notes[0]).toContain("2011");
  });

  it("reports missing figures without inventing them", async () => {
    const empties = [json([{ total: 0 }, null]), json([{ message: [{ id: "120" }] }]), reply(null)];
    fetchMock.mockImplementation(async () => empties.pop() ?? json([{ total: 0 }, null]));
    const result = await getCountryIndicators("TW");
    expect(result.values).toEqual([]);
    expect(result.noData).toHaveLength(INDICATORS.length);
  });

  it("keeps the other figures when one fails, and retries only the failed one", async () => {
    fetchMock.mockImplementation(async (url) => {
      if (String(url).includes("NE.TRD.GNFS.ZS")) throw new DOMException("slow", "TimeoutError");
      return reply(1);
    });
    const first = await getCountryIndicators("IN");
    expect(first.failed).toEqual(["trade_share_of_gdp"]);
    expect(first.values).toHaveLength(INDICATORS.length - 1);

    fetchMock.mockReset();
    fetchMock.mockImplementation(async () => reply(1));
    const second = await getCountryIndicators("IN");
    expect(second.failed).toEqual([]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("reports an error when every request fails", async () => {
    fetchMock.mockImplementation(async () => new Response("", { status: 429 }));
    await expect(getCountryIndicators("IN")).rejects.toMatchObject({ kind: "rate_limited" });
    clearHealth();
    fetchMock.mockImplementation(async () => json([{ message: [{ id: "175" }] }]));
    await expect(getCountryIndicators("IN")).rejects.toMatchObject({ kind: "invalid_response" });
  });

  it("refuses anything that is not a two-letter code", async () => {
    await expect(getCountryIndicators("../x")).rejects.toThrow();
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("resolveCountryCode", () => {
  it.each([
    ["India", "IN"], ["in", "IN"], [" united kingdom ", "GB"], ["UK", "GB"], ["USA", "US"],
    ["Germany", "DE"], ["South Korea", "KR"], ["Turkey", "TR"], ["Vietnam", "VN"], ["Kosovo", "XK"],
  ])("%s becomes %s", (name, code) => expect(resolveCountryCode(name)).toBe(code));

  it.each(["Atlantis", "ZZ", "EU", "QQ", "constructor", ""])("does not recognise %j", (name) =>
    expect(resolveCountryCode(name)).toBeNull(),
  );
});
