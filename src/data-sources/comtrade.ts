import { z } from "zod";
import { codesFor } from "./country-codes";
import { type Figure, figure } from "./figure";
import type { Industry } from "./industries";
import { load } from "./load";

const schema = z.object({
  data: z.array(
    z.object({
      refYear: z.number(),
      flowCode: z.string(),
      cmdCode: z.string(),
      partnerCode: z.number(),
      primaryValue: z.number().nullable(),
    }),
  ),
});

/** Trade in the industry's goods with the whole world, for the two latest years that exist. Uses two to four requests. */
export async function getTrade(country: string, countryName: string, industry: Industry): Promise<Figure[]> {
  const codes = codesFor(country);
  if (!codes || !industry.hs) return [];
  const { code, name } = industry.hs;
  const lastYear = new Date().getUTCFullYear() - 1;
  const ask = (...wanted: number[]) => Promise.all(
    wanted.map(async (year) => {
      const url = new URL("https://comtradeapi.un.org/public/v1/preview/C/A/HS");
      url.search = new URLSearchParams({
        reporterCode: String(codes.trade),
        period: String(year),
        partnerCode: "0",
        partner2Code: "0",
        cmdCode: code,
        flowCode: "M,X",
        customsCode: "C00",
        motCode: "0",
      }).toString();
      return (await load("un_comtrade", schema, url, { operation: "trade figures", timeoutMs: 12_000, maxBytes: 200_000 })).data;
    }),
  );
  // Some countries, such as the UAE, report two or three years late.
  const recent = (await ask(lastYear, lastYear - 1)).flat();
  const rows = recent.length > 0 ? recent : (await ask(lastYear - 2, lastYear - 3)).flat();
  return rows.flatMap(({ refYear, flowCode, cmdCode, partnerCode, primaryValue }): Figure[] => {
    if (cmdCode !== code || partnerCode !== 0 || !primaryValue || !/^[MX]$/.test(flowCode)) return [];
    const isImport = flowCode === "M";
    return [
      figure({
        metric: isImport ? "imports" : "exports",
        label: isImport ? "Imports" : "Exports",
        value: Math.round(primaryValue),
        unit: "USD",
        period: String(refYear),
        scope: countryName,
        segment: `${name} (HS ${code})`,
        basis: "actual",
        source_id: "un_comtrade",
        source_url: `https://comtradeplus.un.org/TradeFlow?Frequency=A&Flows=${flowCode}&CommodityCodes=${code}&Partners=0&Reporters=${codes.trade}&period=${refYear}&AggregateBy=none&BreakdownMode=plus`,
        excerpt: `Reporter ${codes.trade}, ${isImport ? "imports" : "exports"}, HS ${code}, world, ${refYear}: ${primaryValue}`,
        origin: "customs_records",
        notes: isImport ? [] : ["Exports can include goods that were imported and then sent on again."],
      }),
    ];
  });
}
