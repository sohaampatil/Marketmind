/** Making a number formatter is slow, so one is kept for each number of decimal places. */
const formatters = new Map<number, Intl.NumberFormat>();
const number = (amount: number, digits: number): string => {
  let formatter = formatters.get(digits);
  if (!formatter) formatters.set(digits, (formatter = new Intl.NumberFormat("en", { maximumFractionDigits: digits })));
  return formatter.format(amount);
};

/** Writes a number so that people can read it, without losing what it measures. */
export function formatValue(value: number, unit: string): string {
  const size = Math.abs(value);
  if (unit === "%") return `${number(value, 2)}%`;
  const amount =
    size >= 1e12
      ? `${number(value / 1e12, 3)} trillion`
      : size >= 1e9
        ? `${number(value / 1e9, 3)} billion`
        : size >= 1e6
          ? `${number(value / 1e6, 2)} million`
          : number(value, 2);
  return `${amount} ${unit}`;
}

const SCALES: Record<string, number> = {
  thousand: 1e3, k: 1e3, million: 1e6, mn: 1e6, m: 1e6, billion: 1e9, bn: 1e9, b: 1e9, trillion: 1e12, tn: 1e12, t: 1e12, crore: 1e7, lakh: 1e5,
};
const CURRENCIES: [RegExp, string][] = [
  [/\bAED\b|dirhams?/i, "AED"], [/\bINR\b|₹|rupees?/i, "INR"], [/\bEUR\b|€|euros?/i, "EUR"], [/\bGBP\b|£|pounds? sterling/i, "GBP"],
  [/\bJPY\b|¥|\byen\b/i, "JPY"], [/\bUSD\b|US\$|\$|dollars?/i, "USD"],
];

export interface ParsedNumber {
  value: number;
  unit: string | null;
  /** Half of the last digit that was written, so "391 billion" may be out by 0.5 billion. */
  rounding: number;
}

/** Finds the main number in a sentence, such as "$391 billion" or "6.5%". Years are skipped. Returns null if there is none. */
export function parseNumber(text: string): ParsedNumber | null {
  const pattern = /(?<![\p{L}\d.,-])(-?\d{1,3}(?:,\d{2,3})+(?:\.\d+)?|-?\d+(?:\.\d+)?)\s*(%|per ?cent\b|(?:thousand|million|billion|trillion|crore|lakh|bn|mn|tn|k|m|b|t)\b)?/giu;
  const candidates = [...text.matchAll(pattern)].map((match) => {
    const raw = match[1]!;
    const suffix = match[2]?.toLowerCase();
    const isPercent = suffix === "%" || Boolean(suffix?.startsWith("per"));
    const isYear = !suffix && /^(19|20)\d{2}$/.test(raw);
    const plain = raw.replaceAll(",", "");
    const scale = suffix && !isPercent ? (SCALES[suffix] ?? 1) : 1;
    const decimals = plain.split(".")[1]?.length ?? 0;
    const zeros = decimals > 0 || isPercent ? 0 : (/0+$/.exec(plain)?.[0].length ?? 0);
    return { value: Number(plain) * scale, rounding: (10 ** (zeros - decimals) * scale) / 2, isPercent, isYear, hasSuffix: Boolean(suffix) };
  });
  // "Grew 5% in 2024" has a number and a year, so a number with a unit comes first.
  const best = candidates.find(({ hasSuffix }) => hasSuffix) ?? candidates.find(({ isYear }) => !isYear);
  if (!best) return null;
  return { value: best.value, rounding: best.rounding, unit: best.isPercent ? "%" : (CURRENCIES.find(([sign]) => sign.test(text))?.[1] ?? null) };
}

export const parseYear = (text: string): string | null => {
  const full = /(?<![\d$€£,.])(19[5-9]\d|20\d{2})(?![\d,]\d|\d|\s*(?:%|million|billion))/.exec(text)?.[1];
  const short = /\bFY\s?'?(\d{2})\b/i.exec(text)?.[1];
  return full ?? (short ? `20${short}` : null);
};
