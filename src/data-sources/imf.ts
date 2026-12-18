import { z } from "zod";
import { ProviderError } from "../utils/errors";
import { codesFor } from "./country-codes";
import { basisForYear, type Figure, figure, type Metric } from "./figure";
import { isInEurostat } from "./eurostat";
import { load } from "./load";

const schema = z.object({
  data: z.object({
    dataSets: z.array(
      z.object({
        series: z
          .record(
            z.string(),
            z.object({
              attributes: z.array(z.union([z.string(), z.number(), z.null()])).optional(),
              observations: z.record(z.string(), z.array(z.unknown())),
            }),
          )
          .optional(),
      }),
    ),
    structures: z.array(
      z.object({
        dimensions: z.object({
          series: z.array(z.object({ id: z.string(), values: z.array(z.object({ id: z.string() })) })),
          observation: z.array(z.object({ values: z.array(z.object({ value: z.string() })) })),
        }),
        attributes: z.object({ series: z.array(z.object({ id: z.string() })).optional() }),
      }),
    ),
  }),
});

const INDICATORS: Record<string, { metric: Metric; label: string; unit: string }> = {
  NGDPD: { metric: "gdp", label: "GDP, current prices (US dollars)", unit: "USD" },
  NGDP_RPCH: { metric: "gdp_growth", label: "Real GDP growth (annual %)", unit: "%" },
  NGDPDPC: { metric: "gdp_per_capita", label: "GDP per person, current prices (US dollars)", unit: "USD" },
  PCPIPCH: { metric: "inflation", label: "Inflation, average consumer prices (annual %)", unit: "%" },
  LP: { metric: "population", label: "Population", unit: "people" },
  LUR: { metric: "unemployment", label: "Unemployment rate (% of labour force)", unit: "%" },
};

/** The IMF uses financial years for these countries, so their figures do not match calendar years. */
const FINANCIAL_YEAR: Record<string, string> = {
  IN: "April to March",
  BD: "July to June",
  EG: "July to June",
  PK: "July to June",
  NP: "mid-July to mid-July",
  IR: "late March to late March",
  ET: "July to July",
  MM: "April to March",
};
export const usesFinancialYear = (country: string) => Object.hasOwn(FINANCIAL_YEAR, country);

/** Yearly figures from 2000 to one year ahead, for six main indicators. Uses one request. */
export async function getImfFigures(country: string, countryName: string): Promise<Figure[]> {
  const codes = codesFor(country);
  if (!codes) return [];
  const url = new URL(
    `https://api.imf.org/external/sdmx/3.0/data/dataflow/IMF.RES/WEO/+/${codes.iso3}.${Object.keys(INDICATORS).join("+")}.A`,
  );
  let reply: z.infer<typeof schema>;
  try {
    reply = await load("imf", schema, url, { operation: "World Economic Outlook figures", timeoutMs: 12_000, maxBytes: 200_000 });
  } catch (error) {
    // The IMF has no figures for a few places, such as Cuba.
    if (error instanceof ProviderError && error.kind === "not_found") return [];
    throw error;
  }
  const structure = reply.data.structures[0];
  const years = structure?.dimensions.observation[0]?.values ?? [];
  const names = structure?.dimensions.series.find(({ id }) => id === "INDICATOR")?.values ?? [];
  const updatedAt = (structure?.attributes.series ?? []).findIndex(({ id }) => id === "COUNTRY_UPDATE_DATE");
  const lastYear = new Date().getUTCFullYear() + 1;

  return Object.entries(reply.data.dataSets[0]?.series ?? {}).flatMap(([key, { attributes, observations }]) => {
    const id = names[Number(key.split(":")[1])]?.id ?? "";
    const indicator = INDICATORS[id];
    if (!indicator) return [];
    const updated = attributes?.[updatedAt];
    return Object.entries(observations).flatMap(([index, [raw]]): Figure[] => {
      const year = Number(years[Number(index)]?.value);
      const value = typeof raw === "string" && raw !== "" ? Number(raw) : Number.NaN;
      if (!Number.isFinite(value) || !(year >= 2000 && year <= lastYear)) return [];
      const basis = basisForYear(year);
      return [
        figure({
          ...indicator,
          value,
          period: String(year),
          ...(usesFinancialYear(country) ? { period_note: `Financial year, ${FINANCIAL_YEAR[country]}` } : {}),
          scope: countryName,
          basis,
          source_id: "imf",
          source_url: `https://www.imf.org/external/datamapper/${id}@WEO/${codes.iso3}`,
          excerpt: `World Economic Outlook, ${id}, ${codes.iso3}, ${year}: ${String(raw)}`,
          published: typeof updated === "string" ? toIsoDate(updated) : null,
          origin: "national_statistics",
          notes: [
            ...(indicator.metric === "inflation" && isInEurostat(country)
              ? ["The IMF often uses the harmonised European price index here, which can differ from the national inflation rate."]
              : []),
            ...(basis === "actual"
              ? []
              : [basis === "projection" ? "IMF forecast for a year that is not over." : "A recent year, so the IMF may still revise it."]),
          ],
        }),
      ];
    });
  });
}

/** "9/29/2026" becomes "2026-09-29". */
function toIsoDate(text: string): string | null {
  const match = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(text);
  return match ? `${match[3]}-${match[1]!.padStart(2, "0")}-${match[2]!.padStart(2, "0")}` : null;
}
