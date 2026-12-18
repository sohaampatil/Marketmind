import type { SourceId } from "./registry";
import { retrievalTime } from "../utils/request-scope";
import { getSource } from "./registry";

/** What a figure measures. The same name is used for the same thing in every source. */
export const METRICS = [
  "gdp", "gdp_growth", "gdp_per_capita", "population", "inflation", "unemployment", "internet_users", "trade_share_of_gdp",
  "industry_turnover", "industry_enterprises", "industry_employment", "industry_value_added", "average_monthly_earnings",
  "imports", "exports", "establishments", "payroll",
  "revenue", "net_income", "operating_income", "total_assets", "employees",
] as const;
export type Metric = (typeof METRICS)[number];

/**
 * One number from one source, in standard units: whole numbers (not thousands or millions), percentages as
 * 5.2 for 5.2%, and money in the currency named by `unit`.
 */
export interface Figure {
  metric: Metric;
  label: string;
  value: number;
  unit: string;
  /** The year or financial year the figure is for, such as "2024". */
  period: string;
  period_note?: string;
  /** What the figure covers, such as "Germany" or "Apple Inc.". */
  scope: string;
  /** Narrower than the scope, such as "Retail (NACE G47)". */
  segment?: string;
  /** `actual`: reported. `estimate`: modelled, or too recent to be final. `projection`: for a year that is not over. */
  basis: "actual" | "estimate" | "projection";
  source_id: SourceId;
  source_url: string;
  /** The source's own code and number, so the figure can be checked. */
  excerpt: string;
  /** When the source published or updated it. Null if the source does not say. Never guessed. */
  published: string | null;
  retrieved_at: string;
  /** Where the source got it. Two sources with the same origin do not confirm each other. */
  origin: string;
  notes: string[];
}

type Input = Omit<Figure, "retrieved_at" | "notes" | "published"> & { notes?: string[]; published?: string | null; retrieved_at?: string };

/** Dated when the source's data was really fetched. A copy kept in memory keeps its first date. */
export const figure = ({ notes = [], published = null, retrieved_at, ...rest }: Input): Figure => ({
  ...rest,
  published,
  notes,
  retrieved_at: retrieved_at ?? retrievalTime(rest.source_id) ?? new Date().toISOString(),
});

export const attributionFor = (id: SourceId): string => {
  const { attribution, licence } = getSource(id);
  return `${attribution}. Licence: ${licence}.`;
};

/** A year that is not over cannot have a real figure yet, and last year's is often still an estimate. */
export function basisForYear(year: number): Figure["basis"] {
  const thisYear = new Date().getUTCFullYear();
  if (year >= thisYear) return "projection";
  return year === thisYear - 1 ? "estimate" : "actual";
}
