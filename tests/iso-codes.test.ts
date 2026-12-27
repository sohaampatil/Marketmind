import { afterEach, describe, expect, it, vi } from "vitest";
import { rowsFromEntities } from "../src/providers/wikidata-entities";
import { checkLiveIsoCode, clearIsoCorrections, ISO_CODES_BY_ENTITY, ISO_CODES_TAKEN_ON, isoCodesWith, isoCorrections } from "../src/providers/wikidata-iso-codes";

// Mocked: how MarketMind's dated copy of Wikidata's country codes is kept in step with the live query.
afterEach(() => {
  clearIsoCorrections();
  vi.restoreAllMocks();
});

describe("country-code copy", () => {
  it("is dated, and holds well-formed codes only", () => {
    expect(ISO_CODES_TAKEN_ON).toMatch(/^\d{4}-\d\d-\d\d$/);
    expect(Object.keys(ISO_CODES_BY_ENTITY).length).toBeGreaterThan(200);
    for (const [id, code] of Object.entries(ISO_CODES_BY_ENTITY)) {
      expect(id).toMatch(/^Q\d+$/);
      expect(code).toMatch(/^[A-Z]{2}$/);
    }
    // Wikidata gives the Netherlands' kingdom (Q55) no code; the country (Q29999) has NL. The copy must not invent one.
    expect(ISO_CODES_BY_ENTITY.Q55).toBeUndefined();
    expect(ISO_CODES_BY_ENTITY.Q29999).toBe("NL");
  });

  it("finds no difference when the live query agrees, and for linked entries that are not countries", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(checkLiveIsoCode("Q30", "US")).toBe(false);
    expect(checkLiveIsoCode("Q42", null)).toBe(false);
    expect(isoCorrections().size).toBe(0);
    expect(warn).not.toHaveBeenCalled();
  });

  it("logs a difference once, and lets the fallback give the live code instead of the copy's", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    // As if Wikidata changed the code of an entry, or gave one to an entry the copy lacks, or removed one.
    expect(checkLiveIsoCode("Q30", "XU")).toBe(true);
    expect(checkLiveIsoCode("Q30", "XU")).toBe(true);
    expect(checkLiveIsoCode("Q55", "NL")).toBe(true);
    expect(checkLiveIsoCode("Q145", null)).toBe(true);
    expect(warn).toHaveBeenCalledTimes(3);
    expect(JSON.parse(String(warn.mock.calls[0]![0]))).toMatchObject({ reference: "iso_codes", entity: "Q30", copy: "US", live: "XU", copy_taken_on: ISO_CODES_TAKEN_ON });
    const codes = isoCodesWith(isoCorrections());
    expect(codes.Q30).toBe("XU");
    expect(codes.Q55).toBe("NL");
    expect(codes.Q145).toBeUndefined();
    // The fallback's rows then carry the live code.
    const entity = { id: "Q1", claims: { P17: [{ rank: "normal", mainsnak: { snaktype: "value", datavalue: { type: "wikibase-entityid", value: { id: "Q30" } } } }] }, sitelinks: {} };
    const [row] = rowsFromEntities(["Q1"], { Q1: entity }, ["P17"], new Map([["Q30", { en: { value: "United States" } }]]), Date.now(), codes);
    expect(row?.iso?.value).toBe("XU");
  });

  it("forgets a difference once the live query agrees with the copy again", () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    checkLiveIsoCode("Q30", "XU");
    checkLiveIsoCode("Q30", "US");
    expect(isoCorrections().has("Q30")).toBe(false);
  });
});
