import { getTrade } from "../data-sources/comtrade";
import { getEuropeanIndustry } from "../data-sources/eurostat";
import type { Figure, Metric } from "../data-sources/figure";
import { getEarnings, getIndustryEmployment, getInflation } from "../data-sources/ilostat";
import { getImfFigures } from "../data-sources/imf";
import type { SourceId } from "../data-sources/registry";
import { getUsIndustry } from "../data-sources/us-census";
import { getWorldBankFigures } from "../data-sources/world-bank";
import { toSafeMessage } from "../utils/errors";
import { type Calculation, growthCalculation } from "./calculate";
import { type Claim, claimFromFigure, type ClaimList } from "./claims";
import { separatePriceIndexes } from "./inflation";
import type { Plan, Understood } from "./plan";

export interface CountryEvidence {
  figures: Figure[];
  failed: { source: SourceId; reason: string }[];
}

/** Collects every figure that was planned. A source that fails is reported, and the others still count. */
export async function loadCountryFigures(asked: Understood, plan: Plan, shortWorldBank: boolean): Promise<CountryEvidence> {
  const { countryCode: code, countryName: name, industry } = asked;
  const failed: CountryEvidence["failed"] = [];
  if (!code || !name) return { figures: [], failed };
  const run = async (source: SourceId, work: () => Promise<Figure[]>): Promise<Figure[]> => {
    if (!plan.has(source)) return [];
    try {
      return await work();
    } catch (error) {
      failed.push({ source, reason: toSafeMessage(error) });
      return [];
    }
  };
  const lists = await Promise.all([
    run("world_bank", async () => {
      const { figures, failed: missing } = await getWorldBankFigures(code, name, shortWorldBank ? ["gdp", "gdp_growth", "internet_users"] : undefined, asked.period);
      if (missing.length > 0) {
        failed.push({ source: "world_bank", reason: `These figures did not arrive: ${missing.map((key) => key.replaceAll("_", " ")).join(", ")}.` });
      }
      return figures;
    }),
    run("imf", () => getImfFigures(code, name)),
    ...(industry
      ? [
          run("eurostat", () => getEuropeanIndustry(code, name, industry)),
          run("us_census", () => getUsIndustry(industry)),
          run("ilostat", () => getIndustryEmployment(code, name, industry)),
          run("un_comtrade", () => getTrade(code, name, industry)),
        ]
      : []),
    run("ilostat", () => getEarnings(code, name)),
    run("ilostat", () => getInflation(code, name)),
  ]);
  return { figures: separatePriceIndexes(lists.flat(), code), failed };
}

/** The source that leads is quoted first, and the others are compared with it. */
const ORDER: SourceId[] = ["eurostat", "us_census", "world_bank", "imf", "ilostat", "un_comtrade"];
const rank = ({ source_id }: Figure) => ORDER.indexOf(source_id);

/** Picks the years to show for one measure. */
export function pickFigures(series: readonly Figure[], { period, wantsForecast }: Pick<Understood, "period" | "wantsForecast">): Figure[] {
  const sorted = [...series].sort((a, b) => Number(b.period) - Number(a.period) || rank(a) - rank(b));
  // One figure for each year, from the source that leads.
  const seen = new Set<string>();
  const years = sorted.filter(({ period: year }) => !seen.has(year) && seen.add(year));
  if (period) {
    const wanted = years.filter(({ period: year }) => Number(year) >= period.from && Number(year) <= period.to);
    return wanted.length <= 2 ? wanted : [wanted[0]!, wanted.at(-1)!];
  }
  const past = years.filter(({ basis }) => basis !== "projection");
  const picked = past.slice(0, 1);
  // The newest figure is often an estimate, so the newest final one is shown with it.
  if (picked[0] && picked[0].basis !== "actual") {
    const final = past.find(({ basis }) => basis === "actual");
    if (final) picked.push(final);
  }
  if (wantsForecast) picked.unshift(...years.filter(({ basis }) => basis === "projection"));
  return picked;
}

/** Measures of size, where a growth rate makes sense. */
const CAN_GROW = new Set<Metric>([
  "gdp", "population", "industry_turnover", "industry_employment", "industry_value_added", "industry_enterprises", "imports", "exports", "average_monthly_earnings",
]);
const GROWTH_YEARS = 5;

export function countryClaims(figures: readonly Figure[], asked: Pick<Understood, "period" | "wantsForecast">, claims: ClaimList, wanted: readonly Metric[]) {
  const added: Claim[] = [];
  const calculations: Calculation[] = [];
  const missing: Metric[] = [];
  const groups = new Map<string, Figure[]>();
  for (const figure of figures) {
    const key = `${figure.metric} ${figure.segment ?? ""}`;
    groups.set(key, [...(groups.get(key) ?? []), figure]);
  }
  for (const metric of wanted) {
    const before = added.length;
    for (const series of [...groups.values()].filter((list) => list[0]?.metric === metric)) {
      const picked = pickFigures(series, asked);
      const oldest = Math.min(...picked.map(({ period }) => Number(period)));
      for (const figure of picked) {
        const claim = claims.add(claimFromFigure(figure, series));
        if (asked.period && oldest > asked.period.from) claim.notes = [...claim.notes, `There are no figures here from before ${oldest}.`];
        added.push(claim);
      }
      if (!CAN_GROW.has(metric) || picked.length === 0) continue;
      // Only the source with the longest history is used, because two sources can measure the same thing differently.
      const count = (id: SourceId) => series.filter(({ source_id }) => source_id === id).length;
      const [main] = [...series].sort((a, b) => count(b.source_id) - count(a.source_id));
      const source = series.filter(({ source_id, basis }) => source_id === main!.source_id && basis !== "projection");
      const last = asked.period?.to ?? Math.max(...source.filter(({ basis }) => basis === "actual").map(({ period }) => Number(period)));
      const first = asked.period && asked.period.from !== asked.period.to ? asked.period.from : last - GROWTH_YEARS;
      const points = source
        .filter(({ period }) => Number(period) >= first && Number(period) <= last)
        .map(({ period, value }) => ({ year: Number(period), value }));
      const { label, segment, scope, unit } = picked[0]!;
      const growth = growthCalculation(`${label}${segment ? `, ${segment}` : ""}, ${scope}`, points, unit);
      if (growth) calculations.push(growth);
    }
    if (added.length === before) missing.push(metric);
  }
  return { claims: added, calculations, missing };
}
