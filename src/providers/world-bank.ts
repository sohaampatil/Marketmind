import { z } from "zod";
import { TtlCache } from "../utils/cache";
import type { Citation, EvidenceStatus } from "../utils/citations";
import { ProviderError } from "../utils/errors";
import { noteFailure } from "../utils/request-scope";
import { fetchJson } from "../utils/http";
import { cleanText } from "../utils/validation";

const PROVIDER = "World Bank";
const API_URL = "https://api.worldbank.org/v2";
// Usually under a second, but can exceed 10 seconds when the World Bank has not served the figure recently.
// Anything slower is reported as failed, and often works on the next try.
const TIMEOUT_MS = 15_000;
const YEARS_TIMEOUT_MS = 8_000;
const OLD_DATA_YEARS = 3;

interface Indicator {
  id: string;
  key: string;
  origin: string;
  status: EvidenceStatus;
}

const NATIONAL_ACCOUNTS = "national statistics offices, OECD and World Bank staff estimates";

/**
 * Each of these was checked in December 2026 and is licensed CC BY 4.0.
 * Check the licence before adding another, because some third-party data is restricted.
 */
export const INDICATORS: readonly Indicator[] = [
  { id: "NY.GDP.MKTP.CD", key: "gdp", origin: NATIONAL_ACCOUNTS, status: "source_derived" },
  { id: "NY.GDP.MKTP.KD.ZG", key: "gdp_growth", origin: NATIONAL_ACCOUNTS, status: "source_derived" },
  { id: "NY.GDP.PCAP.CD", key: "gdp_per_capita", origin: NATIONAL_ACCOUNTS, status: "source_derived" },
  { id: "SP.POP.TOTL", key: "population", origin: "UN Population Division and national statistics offices", status: "estimate" },
  { id: "FP.CPI.TOTL.ZG", key: "inflation", origin: "International Monetary Fund", status: "source_derived" },
  { id: "SL.UEM.TOTL.ZS", key: "unemployment", origin: "International Labour Organization modelled estimates", status: "estimate" },
  { id: "IT.NET.USER.ZS", key: "internet_users", origin: "International Telecommunication Union", status: "source_derived" },
  { id: "NE.TRD.GNFS.ZS", key: "trade_share_of_gdp", origin: NATIONAL_ACCOUNTS, status: "source_derived" },
];

export interface IndicatorValue {
  key: string;
  /** The World Bank's own name, which includes the unit. */
  label: string;
  value: number;
  year: number;
  notes: string[];
  source: Citation;
}

export interface CountryIndicators {
  countryCode: string;
  values: IndicatorValue[];
  /** The World Bank replied, but has no figure. */
  noData: string[];
  /** The request failed, so a figure may exist. */
  failed: string[];
}

const errorSchema = z.tuple([z.object({ message: z.array(z.object({ id: z.string() })).min(1) })]);
const dataSchema = z.tuple([
  z.object({ total: z.number() }),
  z
    .array(
      z.object({
        indicator: z.object({ value: z.string() }),
        date: z.string().regex(/^\d{4}$/),
        value: z.number().nullable(),
      }),
    )
    .nullable(),
]);

// Figures change only a few times a year, so a day-old copy is fine. `null` means "no figure".
const cache = new TtlCache<IndicatorValue | null>(24 * 60 * 60 * 1000, 500, PROVIDER);

const yearsCache = new TtlCache<IndicatorValue[]>(24 * 60 * 60 * 1000, 300, PROVIDER);

/** The latest figure, if it is still in memory. Never asks the World Bank. */
export function knownLatest(countryCode: string, key: string): IndicatorValue | null | undefined {
  const indicator = INDICATORS.find((item) => item.key === key);
  return indicator ? cache.get(`${countryCode}:${indicator.id}`) : undefined;
}

export function clearWorldBankCache(): void {
  cache.clear();
  yearsCache.clear();
}

/** Fetches the latest figure for each indicator. One failed indicator does not affect the others. */
export async function getCountryIndicators(countryCode: string, keys?: readonly string[]): Promise<CountryIndicators> {
  if (!/^[A-Z]{2}$/.test(countryCode)) throw new Error("Expected a two-letter country code");

  // Separate requests, because the World Bank's combined requests hang (seen December 2026).
  const wanted = keys ? INDICATORS.filter(({ key }) => keys.includes(key)) : INDICATORS;
  const outcomes = await Promise.allSettled(wanted.map((indicator) => getIndicator(countryCode, indicator)));
  const result: CountryIndicators = { countryCode, values: [], noData: [], failed: [] };
  let firstError: unknown;
  outcomes.forEach((outcome, index) => {
    const key = wanted[index]!.key;
    if (outcome.status === "rejected") {
      firstError ??= outcome.reason;
      result.failed.push(key);
    } else if (outcome.value) {
      result.values.push(outcome.value);
    } else {
      result.noData.push(key);
    }
  });
  if (result.failed.length === wanted.length) throw firstError;
  return result;
}

async function getIndicator(countryCode: string, indicator: Indicator): Promise<IndicatorValue | null> {
  const cacheKey = `${countryCode}:${indicator.id}`;
  const cached = cache.get(cacheKey);
  if (cached !== undefined) return cached;

  // mrnev=1 asks for the most recent year that has a value.
  const url = new URL(`${API_URL}/country/${countryCode}/indicator/${indicator.id}?format=json&mrnev=1`);
  const data = await fetchJson(url, { provider: PROVIDER, operation: "latest indicator value", timeoutMs: TIMEOUT_MS, maxBytes: 50_000 });
  const value = toValue(data, countryCode, indicator);
  cache.set(cacheKey, value);
  return value;
}

/** Figures for a range of years, newest first. Uses one request. Empty if there are none. */
export async function getIndicatorYears(countryCode: string, key: string, from: number, to: number): Promise<IndicatorValue[]> {
  const indicator = INDICATORS.find((item) => item.key === key);
  if (!indicator || !/^[A-Z]{2}$/.test(countryCode)) return [];
  const cacheKey = `${countryCode}:${indicator.id}:${from}:${to}`;
  const cached = yearsCache.get(cacheKey);
  if (cached) return cached;
  const url = new URL(`${API_URL}/country/${countryCode}/indicator/${indicator.id}?format=json&date=${from === to ? from : `${from}:${to}`}&per_page=100`);
  // These are usually a second opinion on the IMF's figures, so they are not worth a long wait.
  const data = await fetchJson(url, { provider: PROVIDER, operation: "indicator history", timeoutMs: YEARS_TIMEOUT_MS, maxBytes: 50_000 });
  const rows = dataSchema.safeParse(data).data?.[1] ?? [];
  // Each row goes through the same checks as a single figure.
  const values = (rows.length > 0 ? rows : [null]).flatMap((row) => {
    const value = toValue(row ? [{ total: 1 }, [row]] : data, countryCode, indicator);
    return value ? [value] : [];
  });
  yearsCache.set(cacheKey, values);
  return values;
}

function toValue(data: unknown, countryCode: string, indicator: Indicator): IndicatorValue | null {
  const apiError = errorSchema.safeParse(data);
  // Error 120 means the World Bank does not recognise the country.
  if (apiError.success && apiError.data[0].message.every(({ id }) => id === "120")) return null;

  const parsed = dataSchema.safeParse(data);
  if (!parsed.success) {
    const message = `${PROVIDER} returned data in an unexpected format.`;
    noteFailure({ provider: PROVIDER, operation: "reading the reply", failure: "invalid_response", message });
    throw new ProviderError(PROVIDER, "invalid_response", message);
  }
  const latest = parsed.data[1]?.[0];
  if (!latest || latest.value === null) return null;

  const now = new Date();
  const year = Number(latest.date);
  const label = cleanText(latest.indicator.value);
  const notes: string[] = [];
  if (now.getUTCFullYear() - year > OLD_DATA_YEARS) {
    notes.push(`The latest available figure is from ${year}, so it may not reflect current conditions.`);
  }

  return {
    key: indicator.key,
    label,
    value: latest.value,
    year,
    notes,
    source: {
      source_name: "World Bank Open Data",
      source_url: `https://data.worldbank.org/indicator/${indicator.id}?locations=${countryCode}`,
      retrieved_at: now.toISOString(),
      data_type: "Country-level economic indicator",
      evidence_status: indicator.status,
      attribution: `The World Bank: World Development Indicators: ${label} (${indicator.origin}). Licensed under CC BY 4.0.`,
    },
  };
}
