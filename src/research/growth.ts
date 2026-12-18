import type { Metric } from "../data-sources/figure";
import type { Calculation } from "./calculate";
import type { Claim, ClaimList } from "./claims";

type Box = "strengths" | "weaknesses" | "opportunities" | "threats";

/**
 * A PESTLE grid and the beginnings of a SWOT, filled by fixed rules. Parts with no evidence say so,
 * because an empty box is more useful than an invented one.
 */
export function growthInputs(
  list: ClaimList,
  calculations: readonly Calculation[],
  country: string | null,
  company: string | null,
  /** The corporate group of a competitor, by name, so that companies of one group count once. */
  groupOf: (name: string) => string = (name) => name,
) {
  const evidence = [...list.claims];
  const latest = (metric: Metric) => evidence.find((claim) => claim.figure?.metric === metric);
  const ids = (...metrics: Metric[]) => evidence.filter(({ figure }) => figure && metrics.includes(figure.metric as Metric)).map(({ id }) => id);
  const cell = (claim_ids: string[], empty = "No evidence. No connected source covers this.") => ({ claim_ids, note: claim_ids.length === 0 ? empty : null });
  const NOTHING_FOUND = "Nothing in the collected evidence points to one. That does not mean there are none.";
  const swot: Record<Box, string[]> = { strengths: [], weaknesses: [], opportunities: [], threats: [] };
  const infer = (box: Box, claim: string, rule: string, based: (Claim | string)[]) => {
    const added = list.add({
      claim,
      verification: "INFERRED",
      verification_reason: `Follows from a fixed rule: ${rule}`,
      source: null,
      evidence: `Based on ${based.map((item) => (typeof item === "string" ? item : item.id)).join(", ")}.`,
      published: null,
      retrieved_at: null,
      geographic_scope: country,
      reporting_period: null,
      checked_against: [],
      notes: [],
    });
    swot[box].push(added.id);
  };

  const growth = latest("gdp_growth");
  // Nothing is concluded from a figure that sources disagree about.
  if (growth?.figure && growth.verification !== "CONFLICTING") {
    if (growth.figure.value >= 4) infer("opportunities", `The economy of ${country} is growing quickly.`, "GDP growth of 4% or more.", [growth]);
    if (growth.figure.value < 1) infer("threats", `The economy of ${country} is growing slowly or shrinking.`, "GDP growth below 1%.", [growth]);
  }
  const inflation = latest("inflation");
  if (inflation?.figure && inflation.verification !== "CONFLICTING" && inflation.figure.value >= 6) {
    infer("threats", `Prices in ${country} are rising quickly.`, "inflation of 6% or more.", [inflation]);
  }
  const internet = latest("internet_users");
  if (internet?.figure && internet.figure.value >= 80) infer("opportunities", `Most people in ${country} can be reached online.`, "80% or more use the internet.", [internet]);
  if (company) {
    const ending = ` competes with ${company}.`;
    const rivals = evidence.filter(({ claim, verification }) => verification === "PARTIALLY_VERIFIED" && claim.endsWith(ending));
    // A parent and its subsidiary are one competitor here, so they are not counted twice.
    const independent = new Set(rivals.map(({ claim }) => groupOf(claim.slice(0, -ending.length)))).size;
    if (independent >= 3) {
      infer("threats", `${company} has at least ${independent} independent named competitors.`, "three or more competitors, from different corporate groups, named by Wikipedia.", rivals);
    }
    const income = latest("net_income");
    if (income?.figure) {
      const isProfit = income.figure.value > 0;
      infer(isProfit ? "strengths" : "weaknesses", `${company} made a ${isProfit ? "profit" : "loss"} in ${income.reporting_period?.slice(0, 4)}.`, "net income above or below zero.", [income]);
    }
    const sales = calculations.find(({ name }) => name.includes(`revenue, ${company},`));
    if (sales && Math.abs(sales.result.value) >= 5) {
      const isGrowing = sales.result.value > 0;
      infer(isGrowing ? "strengths" : "weaknesses", `The revenue of ${company} has been ${isGrowing ? "growing" : "falling"}.`, "an average change of 5% a year or more.", [`the calculation "${sales.name}"`]);
    }
  }
  return {
    note: "Only what the evidence supports. Empty parts need research that no connected source covers.",
    pestle: {
      political: cell([]),
      economic: cell(ids("gdp_growth", "inflation", "unemployment", "gdp_per_capita")),
      social: cell(ids("population", "average_monthly_earnings")),
      technological: cell(ids("internet_users")),
      legal: cell([]),
      environmental: cell([]),
    },
    swot: {
      strengths: cell(swot.strengths, NOTHING_FOUND),
      weaknesses: cell(swot.weaknesses, NOTHING_FOUND),
      opportunities: cell(swot.opportunities, NOTHING_FOUND),
      threats: cell(swot.threats, NOTHING_FOUND),
    },
  };
}
