import { type CountryIndicators, getCountryIndicators, type IndicatorValue, INDICATORS } from "../providers/world-bank";
import { countryName } from "../utils/country";
import { attributionFor } from "./figure";
import { getImfFigures } from "./imf";

/**
 * The latest World Bank figures. Any that did not arrive are taken from the IMF where it has them, and say so.
 * Fails only if neither source answers.
 */
export async function getEconomy(countryCode: string): Promise<CountryIndicators> {
  let found: CountryIndicators;
  let firstError: unknown;
  try {
    found = await getCountryIndicators(countryCode);
  } catch (error) {
    firstError = error;
    found = { countryCode, values: [], noData: [], failed: INDICATORS.map(({ key }) => key) };
  }
  if (found.failed.length === 0) return found;

  const figures = await getImfFigures(countryCode, countryName(countryCode)).catch(() => []);
  const fromImf = found.failed.flatMap((key): IndicatorValue[] => {
    const latest = figures
      .filter(({ metric, basis }) => metric === key && basis !== "projection")
      .sort((a, b) => Number(b.period) - Number(a.period))[0];
    if (!latest) return [];
    return [
      {
        key,
        label: latest.label,
        value: latest.value,
        year: Number(latest.period),
        notes: ["From the IMF, because the World Bank did not answer.", ...(latest.period_note ? [`${latest.period_note}.`] : []), ...latest.notes],
        source: {
          source_name: "IMF World Economic Outlook",
          source_url: latest.source_url,
          retrieved_at: latest.retrieved_at,
          data_type: "Country-level economic indicator",
          evidence_status: latest.basis === "actual" ? "source_derived" : "estimate",
          attribution: attributionFor("imf"),
        },
      },
    ];
  });
  if (fromImf.length === 0 && firstError) throw firstError;
  const order = INDICATORS.map(({ key }) => key);
  return {
    ...found,
    values: [...found.values, ...fromImf].sort((a, b) => order.indexOf(a.key) - order.indexOf(b.key)),
    failed: found.failed.filter((key) => !fromImf.some((value) => value.key === key)),
  };
}
