import { z } from "zod";
import { cleanText } from "../utils/validation";
import { type Figure, figure, type Metric } from "./figure";
import type { Industry } from "./industries";
import { load } from "./load";
import { readSetting } from "./registry";

const YEAR = 2022;
const COLUMNS: Record<string, { metric: Metric; label: string; unit: string; times: number }> = {
  ESTAB: { metric: "establishments", label: "Business locations", unit: "establishments", times: 1 },
  EMP: { metric: "industry_employment", label: "Employed people", unit: "people", times: 1 },
  PAYANN: { metric: "payroll", label: "Yearly payroll", unit: "USD", times: 1000 },
};
const schema = z.array(z.array(z.string().nullable()));

/** Business locations, jobs and pay for one US industry. Needs CENSUS_API_KEY. Uses one request. */
export async function getUsIndustry(industry: Industry): Promise<Figure[]> {
  const key = readSetting("CENSUS_API_KEY");
  if (!key || !industry.naics) return [];
  const url = new URL(`https://api.census.gov/data/${YEAR}/cbp`);
  url.search = new URLSearchParams({
    get: ["NAICS2017_LABEL", ...Object.keys(COLUMNS)].join(","),
    for: "us:*",
    NAICS2017: industry.naics,
  }).toString();
  const cacheKey = url.href;
  url.searchParams.set("key", key);

  const [header = [], row = []] = await load("us_census", schema, url, { operation: "County Business Patterns", maxBytes: 50_000, cacheKey });
  const label = cleanText(row[header.indexOf("NAICS2017_LABEL")] ?? industry.name);
  return Object.entries(COLUMNS).flatMap(([id, { metric, label: name, unit, times }]): Figure[] => {
    const raw = Number(row[header.indexOf(id)] ?? Number.NaN);
    if (!Number.isFinite(raw) || raw <= 0) return [];
    return [
      figure({
        metric,
        label: name,
        value: raw * times,
        unit,
        period: String(YEAR),
        scope: "United States",
        segment: `${label} (NAICS ${industry.naics})`,
        basis: "actual",
        source_id: "us_census",
        source_url: "https://www.census.gov/programs-surveys/cbp.html",
        excerpt: `County Business Patterns ${YEAR}, ${id}, NAICS ${industry.naics}: ${raw}`,
        origin: "business_statistics",
      }),
    ];
  });
}
