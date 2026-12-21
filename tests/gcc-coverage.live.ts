import fs from "node:fs";
import { afterAll, describe, expect, it } from "vitest";
import { getTrade } from "../src/data-sources/comtrade";
import { findIndustry } from "../src/data-sources/industries";
import { getEarnings, getIndustryEmployment, getInflation } from "../src/data-sources/ilostat";
import { getImfFigures } from "../src/data-sources/imf";
import { getWorldBankFigures } from "../src/data-sources/world-bank";
import { findIndustryCompanies } from "../src/providers/wikidata-industry";
import { withRequestScope } from "../src/utils/request-scope";

/**
 * What the connected sources actually return for each GCC country, measured, not assumed. Writes
 * benchmark/investigation/gcc-coverage-live.json, which docs/V3_GCC_COVERAGE.md is based on.
 * Run: npx vitest run --config vitest.live.config.ts tests/gcc-coverage.live.ts
 */
const COUNTRIES = [
  ["AE", "United Arab Emirates"], ["SA", "Saudi Arabia"], ["QA", "Qatar"], ["KW", "Kuwait"], ["BH", "Bahrain"], ["OM", "Oman"],
] as const;

interface Probe {
  source: string;
  what: string;
  figures: number;
  latest_period: string | null;
  examples: string[];
  error: string | null;
}

const results: Record<string, Probe[]> = {};

async function probe(source: string, what: string, work: () => Promise<{ label: string; period: string; value: number; unit: string }[]>): Promise<Probe> {
  try {
    const figures = await withRequestScope(work);
    const periods = figures.map(({ period }) => period).sort();
    return {
      source, what, figures: figures.length, latest_period: periods.at(-1) ?? null,
      examples: figures.slice(0, 3).map(({ label, period, value, unit }) => `${label}: ${value} ${unit} (${period})`), error: null,
    };
  } catch (error) {
    return { source, what, figures: 0, latest_period: null, examples: [], error: error instanceof Error ? error.message.slice(0, 200) : String(error) };
  }
}

describe("GCC coverage of the connected sources (live)", () => {
  afterAll(() => {
    fs.writeFileSync("benchmark/investigation/gcc-coverage-live.json", JSON.stringify({ checked_at: new Date().toISOString(), results }, null, 1));
  });

  for (const [code, name] of COUNTRIES) {
    it(`${name}: every source answers with figures or a recorded failure`, { timeout: 300_000 }, async () => {
      const retail = findIndustry("retail")!;
      const food = findIndustry("packaged food")!;
      const probes: Probe[] = [];
      probes.push(await probe("World Bank", "country indicators", async () => (await getWorldBankFigures(code, name)).figures));
      probes.push(await probe("IMF WEO", "country indicators", () => getImfFigures(code, name)));
      probes.push(await probe("ILOSTAT", "inflation", () => getInflation(code, name)));
      probes.push(await probe("ILOSTAT", "earnings", () => getEarnings(code, name)));
      probes.push(await probe("ILOSTAT", `employment in ${retail.isicName}`, () => getIndustryEmployment(code, name, retail)));
      probes.push(await probe("UN Comtrade", `trade in ${food.hs?.name ?? "food"}`, () => getTrade(code, name, food)));
      for (const industry of ["telecommunications", "retail", "airline"]) {
        probes.push(await probe("Wikidata", `companies listed in ${industry}`, async () => {
          const found = await withRequestScope(() => findIndustryCompanies(industry, code));
          return found.companies.map((company) => ({ label: company.name, period: "current", value: company.linkedPages, unit: "linked pages" }));
        }));
      }
      results[code] = probes;
      // A measurement, not a pass mark: every probe ran and recorded either figures or its failure.
      expect(probes).toHaveLength(9);
    });
  }
});
