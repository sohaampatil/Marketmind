import { describe, expect, it } from "vitest";
import { getCountryIndicators, INDICATORS } from "../src/providers/world-bank";

// Contacts the real services. Run with `npm run test:live` to check they still work as expected.
describe("World Bank (live)", () => {
  it.each(["IN", "US", "BR", "ER", "TW"])("%s", async (code) => {
    const result = await getCountryIndicators(code);
    console.log(
      [
        code,
        ...result.values.map((v) => `  ${v.label}: ${v.value} (${v.year}) ${v.notes.join(" ")}`),
        `  no data: ${result.noData.join(", ") || "none"}`,
        `  failed: ${result.failed.join(", ") || "none"}`,
      ].join("\n"),
    );
    expect(result.values.length + result.noData.length + result.failed.length).toBe(INDICATORS.length);
    if (code === "IN" || code === "US") {
      expect({ failed: result.failed, noData: result.noData }).toEqual({ failed: [], noData: [] });
    }
    if (code === "IN") expect(result.values.find((v) => v.key === "population")?.value).toBeGreaterThan(1e9);
    if (code === "TW") expect(result.values).toEqual([]);
  });
});
