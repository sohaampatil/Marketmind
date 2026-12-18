import { z } from "zod";
import { ProviderError } from "../utils/errors";
import { cleanText } from "../utils/validation";
import { codesFor } from "./country-codes";
import { basisForYear, type Figure, figure } from "./figure";
import type { Industry } from "./industries";
import { load } from "./load";

const schema = z.array(
  z.object({
    // Outside text: cleaned, so that it cannot carry instructions to an AI app.
    source: z.string().transform((value) => cleanText(value, 120)).optional(),
    classif1: z.string().optional(),
    classif2: z.string().optional(),
    time: z.string().regex(/^\d{4}$/),
    obs_value: z.number().nullable().optional(),
  }),
);
const FIRST_YEAR = 2015;

async function ask(id: string, country: string, extra: Record<string, string>) {
  const codes = codesFor(country);
  if (!codes) return [];
  const url = new URL("https://rplumber.ilo.org/data/indicator/");
  url.search = new URLSearchParams({
    id,
    ref_area: codes.iso3,
    ...extra,
    timefrom: String(FIRST_YEAR),
    // Later years are forecasts.
    timeto: String(new Date().getUTCFullYear() - 1),
    format: ".json",
  }).toString();
  try {
    return await load("ilostat", schema, url, { operation: "labour statistics", timeoutMs: 12_000, maxBytes: 300_000 });
  } catch (error) {
    if (error instanceof ProviderError && error.kind === "not_found") return [];
    throw error;
  }
}

const page = (id: string, country: string) =>
  `https://rshiny.ilo.org/dataexplorer/?id=${id}&ref_area=${codesFor(country)?.iso3 ?? ""}`;

/** Employment in the industry's broad section, from national labour force surveys. Uses one request. */
export async function getIndustryEmployment(country: string, countryName: string, industry: Industry): Promise<Figure[]> {
  const id = "EMP_TEMP_SEX_ECO_NB_A";
  const section = `ECO_ISIC4_${industry.isic}`;
  const rows = await ask(id, country, { sex: "SEX_T", classif1: section });
  return rows.flatMap(({ time, obs_value, source, classif1 }): Figure[] =>
    typeof obs_value !== "number" || classif1 !== section
      ? []
      : [
          figure({
            metric: "industry_employment",
            label: "Employed people",
            value: Math.round(obs_value * 1000),
            unit: "people",
            period: time,
            scope: countryName,
            segment: `${industry.isicName} (ISIC section ${industry.isic})`,
            basis: basisForYear(Number(time)) === "actual" ? "actual" : "estimate",
            source_id: "ilostat",
            source_url: page(id, country),
            excerpt: `${id}, ${section}, ${time}: ${obs_value} thousand${source ? ` (source ${source})` : ""}`,
            origin: "labour_force_survey",
            notes: [`Covers the whole section "${industry.isicName}", which is wider than ${industry.name.toLowerCase()}.`],
          }),
        ],
  );
}

/** Yearly inflation from national price indexes, which can differ from the harmonised European one. Uses one request. */
export async function getInflation(country: string, countryName: string): Promise<Figure[]> {
  const id = "CPI_NCYR_COI_RT_A";
  const allItems = "COI_COICOP_CP01T12";
  const rows = await ask(id, country, { classif1: allItems });
  return rows.flatMap(({ time, obs_value, source, classif1 }): Figure[] =>
    typeof obs_value !== "number" || classif1 !== allItems
      ? []
      : [
          figure({
            metric: "inflation",
            label: "Inflation, consumer prices (annual %)",
            value: obs_value,
            unit: "%",
            period: time,
            scope: countryName,
            basis: basisForYear(Number(time)) === "actual" ? "actual" : "estimate",
            source_id: "ilostat",
            source_url: page(id, country),
            excerpt: `${id}, all items, ${time}: ${obs_value}${source ? ` (source ${source})` : ""}`,
            origin: "national_statistics",
          }),
        ],
  );
}

/** Average monthly earnings of employees across the whole economy, in US dollars. Uses one request. */
export async function getEarnings(country: string, countryName: string): Promise<Figure[]> {
  const id = "EAR_EMTA_SEX_ECO_CUR_NB_A";
  const rows = await ask(id, country, { sex: "SEX_T", classif1: "ECO_SECTOR_TOTAL", classif2: "CUR_TYPE_USD" });
  return rows.flatMap(({ time, obs_value, source, classif1, classif2 }): Figure[] =>
    typeof obs_value !== "number" || classif1 !== "ECO_SECTOR_TOTAL" || classif2 !== "CUR_TYPE_USD"
      ? []
      : [
          figure({
            metric: "average_monthly_earnings",
            label: "Average monthly earnings of employees (US dollars)",
            value: obs_value,
            unit: "USD",
            period: time,
            scope: countryName,
            basis: basisForYear(Number(time)) === "actual" ? "actual" : "estimate",
            source_id: "ilostat",
            source_url: page(id, country),
            excerpt: `${id}, all industries, US dollars, ${time}: ${obs_value}${source ? ` (source ${source})` : ""}`,
            origin: "labour_force_survey",
          }),
        ],
  );
}
