import { z } from "zod";
import { cleanText } from "../utils/validation";
import { codesFor } from "./country-codes";
import { load } from "./load";

const schema = z.object({
  result: z.object({
    rows: z.array(z.object({ title: z.string(), year_start: z.coerce.number(), year_end: z.coerce.number(), url: z.string() })),
  }),
});

/** Lists the business surveys that the World Bank has run in a country. The answers themselves need a free account. */
export async function findSurveys(country: string) {
  const codes = codesFor(country);
  if (!codes) return [];
  const url = new URL("https://microdata.worldbank.org/index.php/api/catalog/search");
  url.search = new URLSearchParams({
    "collection[]": "enterprise_surveys",
    country: codes.iso3,
    ps: "3",
    sort_by: "year",
    sort_order: "desc",
    format: "json",
  }).toString();
  const { result } = await load("enterprise_surveys", schema, url, { operation: "survey indicators", timeoutMs: 10_000, maxBytes: 100_000 });
  return result.rows
    .filter((row) => row.url.startsWith("https://microdata.worldbank.org/"))
    .map((row) => ({
      title: cleanText(row.title),
      years: row.year_start === row.year_end ? String(row.year_end) : `${row.year_start}-${row.year_end}`,
      url: row.url,
    }));
}
