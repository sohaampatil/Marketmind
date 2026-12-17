import { InputError } from "../utils/errors";
import { formatValue } from "./format";

/**
 * All calculations are done here by plain code, never by an AI model. Each one returns its formula, its steps and
 * what it assumes, so it can be repeated by hand.
 */
export interface Calculation {
  name: string;
  formula: string;
  steps: string[];
  result: { value: number; unit: string };
  status: "ESTIMATED";
  assumptions: string[];
  limitations: string[];
}

const round = (value: number, digits = 4) => Number(value.toFixed(digits));

/** Average yearly growth between two years. Returns null when it would not mean anything. */
export function yearlyGrowth(start: { year: number; value: number }, end: { year: number; value: number }): number | null {
  const years = end.year - start.year;
  if (years < 1 || start.value <= 0 || end.value <= 0) return null;
  return ((end.value / start.value) ** (1 / years) - 1) * 100;
}

export function growthCalculation(
  name: string,
  points: readonly { year: number; value: number }[],
  unit: string,
): Calculation | null {
  const sorted = [...points].sort((a, b) => a.year - b.year);
  const first = sorted[0];
  const last = sorted.at(-1);
  if (!first || !last) return null;
  const rate = yearlyGrowth(first, last);
  if (rate === null) return null;
  // A sudden jump usually means that the survey or the definition changed, and not that the market did.
  const jumps = sorted.flatMap((point, index) => {
    const before = sorted[index - 1];
    return before && before.value > 0 && Math.abs(point.value / before.value - 1) > 0.5 ? [`${before.year} to ${point.year}`] : [];
  });
  return {
    name: `Average yearly growth of ${name}, ${first.year} to ${last.year}`,
    formula: "(last / first) ^ (1 / years) - 1",
    steps: [
      `First: ${formatValue(first.value, unit)} in ${first.year}`,
      `Last: ${formatValue(last.value, unit)} in ${last.year}`,
      `Years: ${last.year} - ${first.year} = ${last.year - first.year}`,
      `Result: ${round(rate, 2)}% a year`,
    ],
    result: { value: round(rate, 2), unit: "% a year" },
    status: "ESTIMATED",
    assumptions: ["Growth was even between the two years."],
    limitations: [
      "It is not adjusted for inflation unless the figures already are.",
      ...(jumps.length > 0 ? [`The figures jump by more than half (${jumps.join(", ")}), which usually means the method changed. Do not rely on this rate.`] : []),
    ],
  };
}

export interface MarketInput {
  value: number;
  unit: string;
  /** Year the value is for. */
  year?: number;
  /** Where it came from. Anything without a source is treated as an assumption. */
  source?: string;
}

export interface MarketSizeInput {
  geography: string;
  currency: string;
  top_down?: { total_market: MarketInput; serviceable_share: MarketInput; obtainable_share: MarketInput };
  bottom_up?: {
    potential_customers: MarketInput;
    serviceable_share: MarketInput;
    obtainable_share: MarketInput;
    purchases_per_year: MarketInput;
    average_price: MarketInput;
  };
}

const MAX_YEAR_GAP = 2;

function check(inputs: Record<string, MarketInput>, currency: string, moneyFields: string[]): string[] {
  for (const [name, { value, unit }] of Object.entries(inputs)) {
    const label = name.replaceAll("_", " ");
    if (!Number.isFinite(value) || value < 0) throw new InputError(`${label} must be zero or more.`);
    if (name.endsWith("share")) {
      if (unit !== "%") throw new InputError(`${label} must be a percentage, with the unit "%".`);
      if (value > 100) throw new InputError(`${label} cannot be more than 100%.`);
    }
    if (moneyFields.includes(name) && unit.toUpperCase() !== currency) {
      throw new InputError(`${label} is in ${unit}, but the answer is in ${currency}. Convert it first, because mixing currencies gives a wrong result.`);
    }
  }
  const years = Object.entries(inputs).flatMap(([name, { year }]) => (year ? [{ name, year }] : []));
  const gap = years.length > 1 ? Math.max(...years.map(({ year }) => year)) - Math.min(...years.map(({ year }) => year)) : 0;
  if (gap > MAX_YEAR_GAP) {
    throw new InputError(`The inputs are ${gap} years apart (${years.map(({ name, year }) => `${name.replaceAll("_", " ")}: ${year}`).join(", ")}). Use figures no more than ${MAX_YEAR_GAP} years apart.`);
  }
  return gap > 0 ? [`The inputs are from different years, ${gap} apart.`] : [];
}

const assumed = (inputs: Record<string, MarketInput>) =>
  Object.entries(inputs).flatMap(([name, { value, unit, source }]) =>
    source ? [] : [`${name.replaceAll("_", " ")} = ${value}${unit === "%" ? "%" : ` ${unit}`} has no source, so it is an assumption.`],
  );

/** Works out the total (TAM), serviceable (SAM) and obtainable (SOM) market in one or two ways, and compares them. */
export function marketSize({ geography, currency: rawCurrency, top_down, bottom_up }: MarketSizeInput) {
  if (!top_down && !bottom_up) throw new InputError("Give the inputs for top_down, bottom_up or both.");
  const currency = rawCurrency.toUpperCase();
  const methods: {
    method: "top_down" | "bottom_up";
    tam: number;
    sam: number;
    som: number;
    formulas: string[];
    steps: string[];
    inputs: Record<string, MarketInput>;
    assumptions: string[];
    limitations: string[];
  }[] = [];

  const finish = (method: "top_down" | "bottom_up", tam: number, inputs: Record<string, MarketInput>, tamFormula: string, tamStep: string, limitations: string[]) => {
    const serviceable = inputs.serviceable_share!.value;
    const obtainable = inputs.obtainable_share!.value;
    const sam = (tam * serviceable) / 100;
    const som = (sam * obtainable) / 100;
    methods.push({
      method,
      tam: round(tam, 2),
      sam: round(sam, 2),
      som: round(som, 2),
      formulas: [tamFormula, "SAM = TAM x serviceable share", "SOM = SAM x obtainable share"],
      steps: [
        tamStep,
        `SAM = ${formatValue(tam, currency)} x ${serviceable}% = ${formatValue(sam, currency)}`,
        `SOM = ${formatValue(sam, currency)} x ${obtainable}% = ${formatValue(som, currency)}`,
      ],
      inputs,
      assumptions: assumed(inputs),
      limitations,
    });
  };

  if (top_down) {
    const inputs = { ...top_down };
    const limitations = check(inputs, currency, ["total_market"]);
    finish("top_down", top_down.total_market.value, inputs, "TAM = total market", `TAM = ${formatValue(top_down.total_market.value, currency)}`, limitations);
  }
  if (bottom_up) {
    const inputs = { ...bottom_up };
    const limitations = check(inputs, currency, ["average_price"]);
    const { potential_customers: people, purchases_per_year: purchases, average_price: price } = bottom_up;
    const tam = people.value * purchases.value * price.value;
    finish(
      "bottom_up",
      tam,
      inputs,
      "TAM = potential customers x purchases per year x average price",
      `TAM = ${formatValue(people.value, people.unit)} x ${purchases.value} x ${formatValue(price.value, currency)} = ${formatValue(tam, currency)}`,
      limitations,
    );
  }

  const [first, second] = methods;
  const gap = first && second && Math.min(first.tam, second.tam) > 0 ? Math.max(first.tam, second.tam) / Math.min(first.tam, second.tam) : null;
  return {
    status: "ESTIMATED" as const,
    geography,
    currency,
    methods,
    comparison:
      gap === null
        ? null
        : {
            larger_is_times_smaller: round(gap, 2),
            note: gap <= 1.5 ? "The two methods are reasonably close." : "The two methods differ a lot, so at least one input is probably wrong. Check the inputs before using either result.",
          },
    limitations: [
      "This is arithmetic on the inputs you gave. MarketMind did not check them, so the result is only as good as they are.",
      "Every result is an estimate and not an official statistic.",
    ],
  };
}
