import { z } from "zod";
import { ProviderError } from "../utils/errors";
import { cleanText } from "../utils/validation";
import { type Figure, figure, type Metric } from "./figure";
import type { Industry } from "./industries";
import { load } from "./load";

const schema = z.object({
  updated: z.string().optional(),
  value: z.record(z.string(), z.number().nullable()),
  status: z.record(z.string(), z.string()).optional(),
  id: z.array(z.string()),
  size: z.array(z.number()),
  dimension: z.record(
    z.string(),
    z.object({
      category: z.object({ index: z.record(z.string(), z.number()), label: z.record(z.string(), z.string()).optional() }),
    }),
  ),
});

const COUNTRIES = new Set(
  "AT BE BG HR CY CZ DK EE FI FR DE GR HU IE IT LV LT LU MT NL PL PT RO SK SI ES SE NO IS CH BA RS MK AL TR".split(" "),
);
export const isInEurostat = (country: string) => COUNTRIES.has(country);

const INDICATORS: Record<string, { metric: Metric; label: string; unit: string; times: number }> = {
  NETTUR_MEUR: { metric: "industry_turnover", label: "Industry turnover", unit: "EUR", times: 1e6 },
  AV_MEUR: { metric: "industry_value_added", label: "Industry value added", unit: "EUR", times: 1e6 },
  ENT_NR: { metric: "industry_enterprises", label: "Number of enterprises", unit: "enterprises", times: 1 },
  EMP_NR: { metric: "industry_employment", label: "Employed people", unit: "people", times: 1 },
};
const TURNOVER_NOTE =
  "Sales of companies based in the country, including their exports. It is not the same as what customers there spend.";

/** Official yearly turnover, enterprises, employment and value added for one industry. Uses one request. */
export async function getEuropeanIndustry(country: string, countryName: string, industry: Industry): Promise<Figure[]> {
  const { nace } = industry;
  if (!nace || !isInEurostat(country)) return [];
  const url = new URL("https://ec.europa.eu/eurostat/api/dissemination/statistics/1.0/data/sbs_ovw_act");
  const params = new URLSearchParams({
    format: "JSON",
    lang: "EN",
    geo: country === "GR" ? "EL" : country,
    nace_r2: nace,
    sinceTimePeriod: "2018",
  });
  for (const id of Object.keys(INDICATORS)) params.append("indic_sbs", id);
  url.search = params.toString();

  let reply: z.infer<typeof schema>;
  try {
    reply = await load("eurostat", schema, url, { operation: "industry statistics", timeoutMs: 12_000, maxBytes: 200_000 });
  } catch (error) {
    if (error instanceof ProviderError && error.kind === "not_found") return [];
    throw error;
  }

  const years = reply.dimension.time?.category.index ?? {};
  // Outside text: cleaned, so that it cannot carry instructions to an AI app.
  const naceLabel = cleanText(reply.dimension.nace_r2?.category.label?.[nace] ?? industry.name, 150);
  // Figures are in one long list, ordered by each dimension in turn. All but two dimensions have a single value here.
  const step = reply.size[reply.id.indexOf("time")] ?? 1;
  return Object.entries(reply.dimension.indic_sbs?.category.index ?? {}).flatMap(([id, row]) =>
    Object.entries(years).flatMap(([year, column]): Figure[] => {
      const indicator = INDICATORS[id];
      const position = String(row * step + column);
      const raw = reply.value[position];
      if (!indicator || typeof raw !== "number" || !/^\d{4}$/.test(year)) return [];
      const flag = cleanText(reply.status?.[position] ?? "", 10);
      const isProvisional = /[pe]/.test(flag);
      return [
        figure({
          metric: indicator.metric,
          label: indicator.label,
          value: Math.round(raw * indicator.times),
          unit: indicator.unit,
          period: year,
          scope: countryName,
          segment: `${naceLabel} (NACE ${nace})`,
          basis: isProvisional ? "estimate" : "actual",
          source_id: "eurostat",
          source_url: "https://ec.europa.eu/eurostat/databrowser/view/sbs_ovw_act/default/table",
          excerpt: `sbs_ovw_act, ${id}, ${nace}, ${country}, ${year}: ${raw}${flag ? ` (flag ${flag})` : ""}`,
          published: reply.updated?.slice(0, 10) ?? null,
          origin: "business_statistics",
          notes: [
            ...(isProvisional ? ["Eurostat marks this figure as provisional or estimated."] : []),
            ...(indicator.metric === "industry_turnover" ? [TURNOVER_NOTE] : []),
          ],
        }),
      ];
    }),
  );
}
