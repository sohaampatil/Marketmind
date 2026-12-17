import { getCountryIndicators, getIndicatorYears, INDICATORS } from "../providers/world-bank";
import { basisForYear, type Figure, figure, type Metric } from "./figure";

const UNITS: Record<string, string> = { gdp: "USD", gdp_per_capita: "USD", population: "people" };
const ORIGINS: Record<string, string> = { internet_users: "itu", unemployment: "ilo_model" };

/** World Bank figures in the same form as every other source: the latest, or those for the years asked about. Uses one request for each measure, and there are eight. */
export async function getWorldBankFigures(country: string, countryName: string, keys?: readonly Metric[], period?: { from: number; to: number } | null): Promise<{ figures: Figure[]; failed: string[] }> {
  const { values, failed } = period ? await getYears(country, keys, period) : await getCountryIndicators(country, keys);
  return {
    failed,
    figures: values.map(({ key, label, value, year, notes, source }) =>
      figure({
        metric: key as Metric,
        label,
        value,
        unit: UNITS[key] ?? "%",
        period: String(year),
        scope: countryName,
        basis: source.evidence_status === "estimate" || basisForYear(year) !== "actual" ? "estimate" : "actual",
        source_id: "world_bank",
        source_url: source.source_url,
        excerpt: `${label}, ${year}: ${value}`,
        origin: ORIGINS[key] ?? "national_statistics",
        notes,
      }),
    ),
  };
}

async function getYears(country: string, keys: readonly Metric[] | undefined, { from, to }: { from: number; to: number }) {
  const wanted = INDICATORS.map(({ key }) => key).filter((key) => !keys || keys.includes(key as Metric));
  const outcomes = await Promise.allSettled(
    wanted.map(async (key) => {
      // The latest figure is much quicker and still works when the World Bank is busy, so it is tried first.
      if (from === to && to >= new Date().getUTCFullYear() - 3) {
        const latest = await getCountryIndicators(country, [key]).catch(() => null);
        const match = latest?.values.filter(({ year }) => year === to) ?? [];
        if (match.length > 0) return match;
      }
      return getIndicatorYears(country, key, from, to);
    }),
  );
  const failed = wanted.filter((_, index) => outcomes[index]!.status === "rejected");
  const [first] = outcomes.filter((outcome) => outcome.status === "rejected");
  if (first && failed.length === wanted.length) throw first.reason;
  return { values: outcomes.flatMap((outcome) => (outcome.status === "fulfilled" ? outcome.value : [])), failed };
}
