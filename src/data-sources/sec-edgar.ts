import { z } from "zod";
import { baseName } from "../utils/company-name";
import { ProviderError } from "../utils/errors";
import { cleanText } from "../utils/validation";
import { type Figure, figure, type Metric } from "./figure";
import { load } from "./load";

const schema = z.object({
  entityName: z.string(),
  units: z.record(
    z.string(),
    z.array(
      z.object({
        start: z.string().optional(),
        end: z.string(),
        val: z.number(),
        accn: z.string(),
        form: z.string(),
        filed: z.string(),
        /** The financial year of the report, in the company's own words. */
        fy: z.number().nullish(),
      }),
    ),
  ),
});

type Company = z.infer<typeof schema>;
type Row = Company["units"][string][number];

interface Concept {
  metric: Metric;
  label: string;
  /** Companies use different names for the same line, so several are tried. */
  tags: string[];
  /** The names used by foreign companies that report under international rules. */
  ifrs: string[];
}
const CONCEPTS: Concept[] = [
  {
    metric: "revenue",
    label: "Revenue",
    tags: ["Revenues", "RevenueFromContractWithCustomerExcludingAssessedTax", "SalesRevenueNet"],
    ifrs: ["Revenue", "RevenueFromContractsWithCustomers"],
  },
  { metric: "net_income", label: "Net income", tags: ["NetIncomeLoss"], ifrs: ["ProfitLoss"] },
  { metric: "operating_income", label: "Operating income", tags: ["OperatingIncomeLoss"], ifrs: ["ProfitLossFromOperatingActivities"] },
  { metric: "total_assets", label: "Total assets", tags: ["Assets"], ifrs: ["Assets"] },
];
/**
 * Large foreign companies whose filing number is missing from Wikidata. Each number was checked against the
 * SEC's own records in December 2026. Names are without their legal ending.
 */
const KNOWN_FILERS: Record<string, string> = {
  infosys: "1067491", wipro: "1123799", "hdfc bank": "1144967", "icici bank": "1103838", "dr. reddy's laboratories": "1135951",
  makemytrip: "1495153", "yalla group": "1794350", "sony group": "313838", sony: "313838", novartis: "1114448", sap: "1000184",
  asml: "937966", "asml holding": "937966", "alibaba group": "1577552", alibaba: "1577552", "pdd holdings": "1737806", spotify: "1639920",
  tsmc: "1046179", "taiwan semiconductor manufacturing": "1046179", totalenergies: "879764", toyota: "1094517",
};
export const knownFiler = (name: string): string | null => KNOWN_FILERS[baseName(name)] ?? null;

const ANNUAL_FORM = /^(10-K|20-F|40-F)/;
const DAY = 86_400_000;

async function getConcept(cik: string, taxonomy: string, tag: string): Promise<Company | null> {
  const url = new URL(`https://data.sec.gov/api/xbrl/companyconcept/CIK${cik}/${taxonomy}/${tag}.json`);
  try {
    return await load("sec_edgar", schema, url, { operation: "company filings", maxBytes: 600_000 });
  } catch (error) {
    if (error instanceof ProviderError && error.kind === "not_found") return null;
    throw error;
  }
}

/** Keeps full financial years from annual reports. If a year was corrected later, the newest filing counts. */
export function annualRows(rows: Row[]): Row[] {
  const byEnd = new Map<string, Row>();
  for (const row of rows) {
    if (!ANNUAL_FORM.test(row.form)) continue;
    if (row.start) {
      const days = (Date.parse(row.end) - Date.parse(row.start)) / DAY;
      if (days < 350 || days > 380) continue;
    }
    const known = byEnd.get(row.end);
    if (!known || row.filed > known.filed) byEnd.set(row.end, row);
  }
  return [...byEnd.values()].sort((a, b) => b.end.localeCompare(a.end));
}

/**
 * Target calls the year that ended in February 2024 "2023", while Walmart calls the one that ended in January 2024 "2024".
 * Their annual reports state the year, so for companies like these it is read from there. One report can be mislabelled,
 * so the most common answer counts. Returns 0 or -1, to add to the year in which the financial year ends.
 */
export function yearShift(rows: Row[]): number {
  const latest = new Map<string, Row>();
  for (const row of rows) {
    if (!row.form.startsWith("10-K") || !row.fy) continue;
    const known = latest.get(row.accn);
    if (!known || row.end > known.end) latest.set(row.accn, row);
  }
  const shifts = [...latest.values()].filter(({ end }) => /^\d{4}-0[12]-/.test(end)).map(({ fy, end }) => fy! - financialYear(end));
  return shifts.filter((shift) => shift === -1).length > shifts.length / 2 ? -1 : 0;
}

export interface Filings {
  registered_name: string | null;
  /** Newest first for each measure. */
  figures: Figure[];
}

/** Yearly figures from a company's own reports to the US regulator. Uses up to ten requests. */
export async function getFilings(cik: string, years = 6, metrics?: readonly Metric[]): Promise<Filings> {
  if (!/^\d{1,10}$/.test(cik)) return { registered_name: null, figures: [] };
  const id = cik.padStart(10, "0");
  let name: string | null = null;
  const concepts = metrics ? CONCEPTS.filter(({ metric }) => metrics.includes(metric)) : CONCEPTS;

  const readConcept = async (concept: Concept, taxonomy: string, tags: string[]): Promise<Figure[]> => {
    const replies = await Promise.all(tags.map(async (tag) => ({ tag, reply: await getConcept(id, taxonomy, tag) })));
    const options = replies.flatMap(({ tag, reply }) => {
      if (!reply) return [];
      name ??= cleanText(reply.entityName);
      return Object.entries(reply.units)
        .filter(([unit]) => /^[A-Z]{3}$/.test(unit))
        .map(([unit, rows]) => ({ tag, unit, rows: annualRows(rows), all: rows }))
        .filter(({ rows }) => rows.length > 0);
    });
    // Foreign companies may add a translation into dollars, so the main currency is the one with the most figures.
    const main = [...options].sort(
      (a, b) => b.rows[0]!.end.localeCompare(a.rows[0]!.end) || b.rows.length - a.rows.length,
    )[0];
    if (!main) return [];
    // A company may have changed names for the line, so older years can come from the others. If one year has two,
    // the larger is the total: Wipro files "Revenue" for a small part of its sales next to the full amount.
    const shift = yearShift(main.all);
    const byYear = new Map<string, { tag: string; row: Row }>();
    for (const { tag, unit, rows } of options) {
      if (unit !== main.unit) continue;
      for (const row of rows) {
        const known = byYear.get(row.end);
        if (!known || row.val > known.row.val) byYear.set(row.end, { tag, row });
      }
    }
    return [...byYear.values()]
      .sort((a, b) => b.row.end.localeCompare(a.row.end))
      .slice(0, years)
      .map(({ tag, row }) => toFigure(id, `${taxonomy}:${tag}`, main.unit, concept, row, name ?? "", shift));
  };

  let figures = (await Promise.all(concepts.map((concept) => readConcept(concept, "us-gaap", concept.tags)))).flat();
  // Some companies, such as Toyota, moved to international rules, so old figures mean that the other set is needed too.
  const newest = Math.max(0, ...figures.map(({ period }) => Number(period)));
  if (newest < new Date().getUTCFullYear() - 2) {
    const international = (await Promise.all(concepts.map((concept) => readConcept(concept, "ifrs-full", concept.ifrs)))).flat();
    if (Math.max(0, ...international.map(({ period }) => Number(period))) > newest) figures = international;
  }
  return { registered_name: name, figures };
}

/** A year that ends in the first week of January belongs to the year before. */
export function financialYear(end: string): number {
  const date = new Date(end);
  const isEarlyJanuary = date.getUTCMonth() === 0 && date.getUTCDate() <= 7;
  return date.getUTCFullYear() - (isEarlyJanuary ? 1 : 0);
}

function toFigure(cik: string, tag: string, unit: string, { metric, label }: Concept, row: Row, scope: string, shift: number): Figure {
  return figure({
    metric,
    label,
    value: row.val,
    unit,
    period: String(financialYear(row.end) + shift),
    period_note: row.start ? `Financial year ${row.start} to ${row.end}` : `At ${row.end}`,
    scope,
    basis: "actual",
    source_id: "sec_edgar",
    source_url: `https://www.sec.gov/Archives/edgar/data/${Number(cik)}/${row.accn.replaceAll("-", "")}/`,
    excerpt: `${tag}, ${row.start ? `${row.start} to ` : ""}${row.end}, form ${row.form}: ${unit} ${row.val}`,
    published: row.filed,
    origin: "company_filing",
  });
}
