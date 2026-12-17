import type { Figure, Metric } from "../data-sources/figure";
import { getImfFigures, usesFinancialYear } from "../data-sources/imf";
import { getInflation } from "../data-sources/ilostat";
import { getSource } from "../data-sources/registry";
import { getFilings } from "../data-sources/sec-edgar";
import { getWorldBankFigures } from "../data-sources/world-bank";
import { findCompetitors } from "../tools/find-competitors";
import { baseName } from "../utils/company-name";
import { mentionsName } from "../utils/competition";
import { countryName, findCountries, resolveCountryCode } from "../utils/country";
import { toSafeMessage } from "../utils/errors";
import { agrees as sourcesAgree, isCollected, NOT_COMPARED, sourceOf, type Verification } from "./claims";
import { findCompanyName, type FoundCompany, loadCompany } from "./company";
import { separatePriceIndexes } from "./inflation";
import { formatValue, type ParsedNumber, parseNumber, parseYear } from "./format";

export interface ClaimToCheck {
  claim: string;
  company?: string;
  country?: string;
}

export interface CheckedClaim {
  claim: string;
  verification: Verification;
  /** True only if a source supports it as written. An AI app should repeat only these. */
  supported: boolean;
  explanation: string;
  evidence: { source: ReturnType<typeof sourceOf>; value: string; period: string; excerpt: string; published: string | null; retrieved_at: string }[];
}

type Verdict = Omit<CheckedClaim, "claim">;
const unverified = (explanation: string): Verdict => ({ verification: "UNVERIFIED", supported: false, explanation, evidence: [] });

/** The first match wins, so narrow measures come before broad ones. */
const COUNTRY_MEASURES: [RegExp, Metric][] = [
  [/\bgdp per (capita|person|head)\b/i, "gdp_per_capita"],
  [/\bunemploy\w+/i, "unemployment"],
  [/\binflation|consumer prices?\b/i, "inflation"],
  [/\binternet\b|\bonline\b/i, "internet_users"],
  [/\b(gdp|economy|economic)\b.*\b(gr[eo]w\w*|expand\w*|contract\w*|shr[aiu]nk|fell|declin\w+)|\bgrowth\b.*\b(gdp|economy)\b/i, "gdp_growth"],
  [/\bgdp\b|\bsize of the economy\b/i, "gdp"],
  [/\bpopulation|\binhabitants|\bpeople lived?\b/i, "population"],
];
const COMPANY_MEASURES: [RegExp, Metric][] = [
  [/\boperating (income|profit)\b/i, "operating_income"],
  [/\b(net (income|profit|loss)|profits?|profit after tax)\b/i, "net_income"],
  [/\btotal assets\b/i, "total_assets"],
  [/\b(revenues?|turnover|net sales|total sales|annual sales)\b/i, "revenue"],
];
const COMPETES = /\b(compet\w+|rivals?)\b/i;
const FALLS = /\b(fell|fall|falls|decreas\w+|declin\w+|dropp?\w*|shr[aiu]nk|contract\w*|loss|lost|down)\b/i;
const CHANGES = /\b(gr[eo]w\w*|increas\w+|rose|risen|up|jump\w*|fell|decreas\w+|declin\w+|dropped|down)\b/i;
/** Part of a company or part of a year cannot be checked against figures for the whole. */
const PART = /\b(quarter\w*|q[1-4]|half|monthly|daily|segment|division|unit|per (employee|user|store|share)|margins?|market share|adjusted|pro forma)\b/i;
const WHOLE = /^(total|annual|net|yearly|full-year|consolidated|global|worldwide|overall|reported|the|a|an|in|of|its|had|has|with|posted|made|and|company|company's|group|whose|year|fiscal|financial|operating|gross|'s|’s|s|earned|generated|recorded|was|were|is|record)$/i;

/** How far a claim may be out: half of its last written digit, within sensible limits. */
function matches(claimed: ParsedNumber, actual: number, unit: string): boolean {
  const gap = Math.abs(Math.abs(claimed.value) - Math.abs(actual));
  if (unit === "%") return gap <= Math.max(claimed.rounding, 0.1) + 1e-9;
  const size = Math.abs(actual);
  return gap <= Math.min(Math.max(claimed.rounding, size * 0.005), size * 0.04);
}

const toEvidence = (figure: Figure): CheckedClaim["evidence"][number] => ({
  source: sourceOf(figure.source_id, figure.source_url),
  value: formatValue(figure.value, figure.unit),
  period: figure.period_note ?? figure.period,
  excerpt: figure.excerpt,
  published: figure.published,
  retrieved_at: figure.retrieved_at,
});

/** Compares a stated number with the figures that were found. */
export function judge(claimed: ParsedNumber, isNegative: boolean, year: string | null, figures: readonly Figure[]): Verdict {
  const usable = figures.filter(({ unit }) => claimed.unit === null || claimed.unit === unit);
  const first = figures[0];
  if (!first) return unverified("No connected source returned a figure for this.");
  if (usable.length === 0) {
    return { ...unverified(`The claim is in ${claimed.unit}, but the source reports in ${first.unit}, so they cannot be compared.`), evidence: [toEvidence(first)] };
  }
  const newest = [...usable].sort((a, b) => Number(b.period) - Number(a.period)).find(({ basis }) => basis !== "projection")?.period;
  const wanted = year ?? newest;
  const sameYear = usable.filter(({ period }) => period === wanted);
  // Figures such as growth can be below zero, so the direction has to match as well.
  const agrees = (figure: Figure) => matches(claimed, figure.value, figure.unit) && (figure.value < 0) === (isNegative || claimed.value < 0);
  const said = (list: readonly Figure[]) => list.map((figure) => `${getSource(figure.source_id).name} says ${formatValue(figure.value, figure.unit)}`).join(", ");

  if (sameYear.length === 0) {
    const years = usable.map(({ period }) => Number(period));
    return unverified(`No figure for ${wanted} was found. The years available are ${Math.min(...years)} to ${Math.max(...years)}.`);
  }
  const evidence = sameYear.map(toEvidence);
  const agreeing = sameYear.filter(agrees);
  if (agreeing.length === 0) {
    const other = usable.find(agrees);
    const hint = other ? ` The claimed number matches ${other.period} instead.` : "";
    return { verification: "CONFLICTING", supported: false, explanation: `The claim does not match the source for ${wanted}: ${said(sameYear)}.${hint}`, evidence };
  }
  const isDisputed = sameYear.some((figure) => !agrees(figure) && agreeing.some((other) => !sourcesAgree(figure.value, other.value, figure.unit)));
  if (isDisputed) {
    return { verification: "CONFLICTING", supported: false, explanation: `Sources disagree for ${wanted}: ${said(sameYear)}. Give both.`, evidence };
  }
  if (agreeing.length < sameYear.length) {
    return {
      verification: "PARTIALLY_VERIFIED",
      supported: true,
      explanation: `It matches one source for ${wanted}, and the other is close: ${said(sameYear)}.`,
      evidence,
    };
  }
  const isFinal = agreeing.some(({ basis }) => basis === "actual");
  if (year === null) {
    return {
      verification: "PARTIALLY_VERIFIED",
      supported: true,
      explanation: `It matches the figure for ${wanted}, but the claim does not say which year it is for. Add the year.`,
      evidence,
    };
  }
  const sources = new Set(agreeing.map(({ source_id }) => source_id));
  if (isFinal && sources.size === 1 && agreeing.every(isCollected)) {
    return {
      verification: "PARTIALLY_VERIFIED",
      supported: true,
      explanation: `It matches the figure for ${wanted}: ${said(agreeing)}. ${NOT_COMPARED}`,
      evidence,
    };
  }
  return isFinal
    ? { verification: "VERIFIED", supported: true, explanation: `It matches the official figure for ${wanted}: ${said(agreeing)}.`, evidence }
    : { verification: "ESTIMATED", supported: true, explanation: `It matches, but the source marks ${wanted} as an estimate or forecast: ${said(agreeing)}.`, evidence };
}

async function checkCountry(text: string, metric: Metric, code: string): Promise<Verdict> {
  const name = countryName(code);
  const claimed = parseNumber(text);
  if (!claimed) return unverified("The claim has no number to check.");
  const isPercentage = !["gdp", "gdp_per_capita", "population"].includes(metric);
  if (isPercentage !== (claimed.unit === "%")) return unverified(`The number in the claim is not in the right unit for ${metric.replaceAll("_", " ")}.`);
  // Counts of people have no currency, but "dollars" may appear elsewhere in the sentence.
  if (metric === "population") claimed.unit = null;

  const year = Number(parseYear(text));
  const [imf, worldBank, ilo] = await Promise.allSettled([
    getImfFigures(code, name),
    getWorldBankFigures(code, name, [metric], year ? { from: year, to: year } : null),
    metric === "inflation" ? getInflation(code, name) : [],
  ]);
  const figures = separatePriceIndexes([
    ...(worldBank.status === "fulfilled" ? worldBank.value.figures : []),
    ...(imf.status === "fulfilled" ? imf.value : []),
    ...(ilo.status === "fulfilled" ? ilo.value : []),
  ].filter((figure) => figure.metric === metric), code);
  if (figures.length === 0 && imf.status === "rejected") return unverified(toSafeMessage(imf.reason));
  const verdict = judge(claimed, metric !== "unemployment" && FALLS.test(text), parseYear(text), figures);
  return usesFinancialYear(code) && verdict.verification === "CONFLICTING" && verdict.explanation.startsWith("Sources disagree")
    ? { ...verdict, explanation: `${verdict.explanation} The IMF uses financial years for ${name}, which can explain the difference.` }
    : verdict;
}

async function checkCompany(text: string, metric: Metric, name: string, country: string | undefined): Promise<Verdict> {
  const year = parseYear(text);
  const rest = text.replaceAll(name, " ").replace(/(?<!\d)(19|20)\d\d(?!\d)/g, " ");
  const claimed = parseNumber(rest);
  if (!claimed) return unverified("The claim has no number to check.");
  if (PART.test(rest)) return unverified("It is about part of the company, part of a year or a ratio. Only yearly figures for the whole company can be checked.");
  const before = /([\p{L}’'-]+)\s+(?:revenues?|turnover|sales|net income|profits?)\b/iu.exec(rest)?.[1];
  if (before && !WHOLE.test(before)) return unverified(`It seems to be about part of the company ("${before}"). Only figures for the whole company can be checked.`);
  const place = findCountries(rest)[0];
  if (place) return unverified(`It seems to be about ${place.words} only. Only figures for the whole company can be checked.`);

  const profile = await loadCompany(name, country);
  if (!profile) return unverified(`No company called ${name} was found.`);
  const cik = profile.company.identifiers.sec_cik;
  if (!cik) {
    const { revenue } = profile.profile;
    const hint = metric === "revenue" && revenue.status === "found" ? ` Wikidata lists ${formatValue(revenue.data.value, revenue.data.unit ?? "")} (${revenue.data.year ?? "no year"}), which is not official.` : "";
    return unverified(`No US filing number is known for ${profile.company.name}, and no other connected source has official accounts for it.${hint}`);
  }
  const span = year ? Math.min(Math.max(new Date().getUTCFullYear() - Number(year) + 2, 3), 25) : 3;
  const { figures } = await getFilings(cik, span, [metric]);
  if (claimed.unit !== "%") return judge(claimed, /\bloss\b/i.test(rest), year, figures);

  if (!CHANGES.test(rest)) return unverified("Only yearly changes can be checked as a percentage.");
  const current = year ? figures.find(({ period }) => period === year) : figures[0];
  const previous = current && figures.find(({ period, unit }) => Number(period) === Number(current.period) - 1 && unit === current.unit);
  if (!current || !previous || previous.value <= 0) return unverified("The filings do not have both years that are needed to work out the change.");
  const change = (current.value / previous.value - 1) * 100;
  const isRight = matches(claimed, change, "%") && change < 0 === FALLS.test(rest);
  return {
    verification: isRight ? "ESTIMATED" : "CONFLICTING",
    supported: isRight,
    explanation: `Calculated from two filed figures: ${formatValue(previous.value, previous.unit)} in ${previous.period} and ${formatValue(current.value, current.unit)} in ${current.period}, a change of ${change.toFixed(1)}%.`,
    evidence: [toEvidence(current), toEvidence(previous)],
  };
}

async function checkRivals(text: string, name: string, country: string | undefined): Promise<Verdict> {
  if (/\b(not|never|no longer|n't)\b/i.test(text)) return unverified("Sources cannot show that two companies do not compete.");
  const found = await findCompetitors({ company_name: name, ...(country ? { country } : {}) });
  const others = text.replace(new RegExp(name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "gi"), " ");
  const rivals = found.potential_competitors.filter((other) => mentionsName(others, other.name) || others.toLowerCase().includes(baseName(other.name)));
  const rival = rivals[0];
  if (!rival) return unverified(`MarketMind found no evidence for it. This does not prove that it is wrong, because its list of competitors of ${name} is not complete.`);
  const stated = rival.evidence;
  return {
    verification: stated ? "PARTIALLY_VERIFIED" : "INFERRED",
    supported: Boolean(stated),
    explanation: `${stated ? "Wikipedia says so" : "No source says so, but there are signs of it"}, for ${rivals.map((other) => other.name).join(", ")}. ${rival.reason}`,
    evidence: [
      {
        source: stated ? sourceOf("wikipedia", stated.source_url) : sourceOf("wikidata", rival.source.source_url),
        value: rival.relationship,
        period: "current",
        excerpt: rival.reason,
        published: null,
        retrieved_at: (stated ?? rival.source).retrieved_at,
      },
    ],
  };
}

/** Writes "Domino's" as "Domino's Pizza", so that the rest of the sentence can be read without the name. */
const withFullName = (claim: string, { name, written }: FoundCompany) => (claim.includes(name) ? claim : claim.replaceAll(written, name));

async function check({ claim, company, country }: ClaimToCheck, budget: { rivals: number }): Promise<Verdict> {
  // A sentence with two figures could be half right, so each one has to be checked alone.
  const numbers = claim.match(/\d[\d.,]*\s*(%|per ?cent|million|billion|trillion|bn\b|mn\b|crore)/gi) ?? [];
  if (numbers.length > 1) return unverified("It contains more than one figure. Split it into single claims and check each one.");

  const companyMeasure = COMPANY_MEASURES.find(([words]) => words.test(claim))?.[1];
  const countryMeasure = COUNTRY_MEASURES.find(([words]) => words.test(claim))?.[1];
  if (COMPETES.test(claim) && !companyMeasure) {
    const found = company ? { name: company, written: company } : await findCompanyName(claim);
    if (!found) return unverified("No company was recognised. Give one in the 'company' field.");
    if (budget.rivals < 1) return unverified("Only one claim about competitors can be checked at a time. Check this one separately.");
    budget.rivals -= 1;
    return checkRivals(withFullName(claim, found), found.name, country);
  }
  if (companyMeasure) {
    const found = company ? { name: company, written: company } : await findCompanyName(claim);
    if (!found) return unverified("No company was recognised. Give one in the 'company' field.");
    return checkCompany(withFullName(claim, found), companyMeasure, found.name, country);
  }
  const code = (country ? resolveCountryCode(country) : null) ?? findCountries(claim)[0]?.code;
  if (countryMeasure && code) {
    const mention = findCountries(claim).find((found) => found.code === code);
    if (mention?.isCity) return unverified(`No connected source has figures for ${mention.words} alone.`);
    return checkCountry(claim, countryMeasure, code);
  }
  return unverified("No connected source can check this kind of claim. Do not present it as a fact.");
}

/** Checks each claim on its own. One that cannot be checked is UNVERIFIED, and never assumed to be right. */
export async function verifyClaims(claims: readonly ClaimToCheck[]): Promise<{ results: CheckedClaim[]; summary: Record<string, number> }> {
  const budget = { rivals: 1 };
  const results: CheckedClaim[] = [];
  // One after another, so that a claim can reuse what an earlier one loaded.
  for (const item of claims) {
    try {
      results.push({ claim: item.claim, ...(await check(item, budget)) });
    } catch (error) {
      results.push({ claim: item.claim, ...unverified(`It could not be checked. ${toSafeMessage(error)}`) });
    }
  }
  const summary: Record<string, number> = {};
  for (const { verification } of results) summary[verification] = (summary[verification] ?? 0) + 1;
  return { results, summary };
}
