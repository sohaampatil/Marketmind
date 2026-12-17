import type { Figure } from "../data-sources/figure";
import { findIndustry } from "../data-sources/industries";
import { getFilings } from "../data-sources/sec-edgar";
import { searchWikidata } from "../providers/wikidata";
import { analyseCompany } from "../tools/analyse-company";
import { looksLikeCompany } from "../tools/search-company";
import { baseName, commonName, isShortFor } from "../utils/company-name";
import { toSafeMessage } from "../utils/errors";
import { type Calculation, growthCalculation } from "./calculate";
import { type Claim, claimFromFigure, type ClaimList, sourceOf } from "./claims";
import { formatValue } from "./format";
import { findNameCandidates, type Period } from "./plan";

type Analysis = Awaited<ReturnType<typeof analyseCompany>>;
export interface CompanyProfile {
  company: NonNullable<Analysis["company"]>;
  profile: NonNullable<Analysis["profile"]>;
  wikipedia_summary: NonNullable<Analysis["wikipedia_summary"]>;
  other_matches: NonNullable<Analysis["other_matches"]>;
}

/** A short name such as "Hilton" is only taken for a longer one if that company is widely known. */
const WELL_KNOWN = 20;

export interface FoundCompany {
  /** The name to look it up by. */
  name: string;
  /** The name as it was written in the question. */
  written: string;
}

/** Finds the company that a question is about, by its exact name or as the short name of a well-known company. */
export async function findCompanyName(question: string): Promise<FoundCompany | null> {
  for (const written of findNameCandidates(question).slice(0, 2)) {
    const companies = (await searchWikidata(written)).entities.filter(looksLikeCompany);
    if (companies.some((entity) => baseName(entity.name) === baseName(written))) return { name: written, written };
    const match =
      companies.find((entity) => commonName(entity.name) === commonName(written)) ??
      companies.find((entity) => entity.linkedPages >= WELL_KNOWN && entity.alias?.toLowerCase() === written.toLowerCase()) ??
      // "Airlines" is an industry and not a short name for United Airlines.
      (findIndustry(written) ? undefined : companies.find((entity) => entity.linkedPages >= WELL_KNOWN && isShortFor(written, entity.name)));
    if (match) return { name: match.name, written };
  }
  return null;
}

export async function loadCompany(name: string, country?: string): Promise<CompanyProfile | null> {
  const { company, profile, wikipedia_summary, other_matches } = await analyseCompany({ company_name: name, ...(country ? { country } : {}) });
  return company && profile && wikipedia_summary && other_matches ? { company, profile, wikipedia_summary, other_matches } : null;
}

/** Says so when the closest match has another name, so that two companies are not mixed up. */
export function identityNotes(asked: string, { company, other_matches }: CompanyProfile): string[] {
  const notes: string[] = [];
  if (commonName(company.name) !== commonName(asked)) {
    notes.push(`The closest match for "${asked}" is ${company.name}. Check that it is the company you meant.`);
  }
  const same = other_matches.filter((other) => baseName(other.name) === baseName(company.name));
  if (same.length > 0) {
    notes.push(`Other entries share this name: ${same.map((other) => other.description ?? other.name).join("; ")}.`);
  }
  return notes;
}

/** Who the company is, from Wikidata and Wikipedia. These are never more than partly verified. */
export function identityClaims({ company, profile, wikipedia_summary }: CompanyProfile, claims: ClaimList): Claim[] {
  const added: Claim[] = [];
  const add = (claim: string, evidence: string, cited: { source_url: string; retrieved_at: string }, source: "wikidata" | "wikipedia" = "wikidata") =>
    added.push(
      claims.add({
        claim,
        verification: "PARTIALLY_VERIFIED",
        verification_reason: `${source === "wikidata" ? "Wikidata" : "Wikipedia"} says this, but volunteers edit it, so check it with the company.`,
        source: sourceOf(source, cited.source_url),
        evidence,
        published: null,
        retrieved_at: cited.retrieved_at,
        geographic_scope: null,
        reporting_period: null,
        checked_against: [],
        notes: [],
      }),
    );
  const about = profile.business_overview;
  if (about.status === "found") {
    const from = (property: string) => about.sources.find(({ source_url }) => source_url.endsWith(property)) ?? about.sources[0]!;
    const { description, industries, founded_year, founded_note } = about.data;
    if (description) add(`${company.name} is described as: ${description}.`, description, about.sources[0]!);
    if (industries.length > 0) {
      add(`${company.name} works in: ${industries.join(", ")}.`, `industry (P452): ${industries.join(", ")}`, from("#P452"));
    }
    if (founded_year) {
      add(`${company.name} was founded in ${founded_year}.${founded_note ? ` ${founded_note}` : ""}`, `inception (P571): ${founded_year}`, from("#P571"));
    }
  }
  const places = profile.geographic_presence;
  if (places.status === "found" && places.data.headquarters.length > 0) {
    const names = places.data.headquarters.join(", ");
    add(`${company.name} has its headquarters in ${names}.`, `headquarters (P159): ${names}`, places.sources[0]!);
  }
  const group = profile.group_structure;
  if (group.status === "found" && group.data.parent_organisations.length > 0) {
    const names = group.data.parent_organisations.join(", ");
    add(`${company.name} is part of ${names}.`, `parent organisation (P749): ${names}`, group.sources[0]!);
  }
  if (wikipedia_summary.status === "found") {
    add(`Wikipedia introduces ${company.name} like this: ${wikipedia_summary.data}`, wikipedia_summary.data, wikipedia_summary.sources[0]!, "wikipedia");
  }
  return added;
}

export interface Financials {
  claims: Claim[];
  calculations: Calculation[];
  /** Why official figures are missing, if they are. */
  unavailable: { item: string; reason: string }[];
  notes: string[];
  /** Set if the filings exist but did not load. */
  problem: string | null;
}

const inPeriod = (period: string, wanted: Period | null) => !wanted || (Number(period) >= wanted.from && Number(period) <= wanted.to);

/** Yearly figures from the company's own filings. Without filings, one figure from Wikidata may be given, clearly marked. */
export async function loadFinancials({ company, profile }: CompanyProfile, claims: ClaimList, period: Period | null, years = 3): Promise<Financials> {
  const cik = company.identifiers.sec_cik;
  const result: Financials = { claims: [], calculations: [], unavailable: [], notes: [], problem: null };
  let why = `No US filing number is known for ${company.name}. Private companies and many foreign ones do not file there, and no other connected source has official company accounts. Check the company's own annual report.`;
  if (cik) {
    try {
      const span = period ? new Date().getUTCFullYear() - period.from + 2 : Math.max(years, 2);
      const { registered_name, figures } = await getFilings(cik, Math.min(span, 25));
      const wanted = figures.filter((figure) => inPeriod(figure.period, period));
      if (wanted.length > 0) {
        if (registered_name) result.notes.push(`Figures are for "${registered_name}", as registered with the US regulator. Years are the company's financial years.`);
        result.claims = wanted.map((figure) => claims.add(claimFromFigure(figure)));
        result.calculations = companyCalculations(wanted, company.name);
        if (!wanted.some(({ metric }) => metric === "revenue")) {
          result.unavailable.push({ item: "Revenue", reason: "The filings do not give it in a form that can be read automatically. Open the filing to see it." });
        }
        return result;
      }
      why = period
        ? `The filings have no full-year figures for ${period.from === period.to ? period.from : `${period.from} to ${period.to}`}.`
        : "The filings have no full-year figures that can be read automatically.";
    } catch (error) {
      result.problem = toSafeMessage(error);
      why = `The company's filings could not be loaded. ${result.problem}`;
    }
  }
  result.unavailable.push({ item: "Official financial figures", reason: why });

  const { revenue } = profile;
  if (revenue.status === "found" && revenue.sources[0]?.source_name === "Wikidata" && (!period || (revenue.data.year !== null && inPeriod(String(revenue.data.year), period)))) {
    const { value, unit, year } = revenue.data;
    const source = revenue.sources[0]!;
    result.claims.push(
      claims.add({
        claim: `Revenue, ${company.name}: ${formatValue(value, unit ?? "(currency not stated)")} (${year ?? "year not stated"}).`,
        verification: year === null ? "UNVERIFIED" : "PARTIALLY_VERIFIED",
        verification_reason:
          year === null
            ? "Wikidata gives this figure without a year, so it cannot be checked."
            : "Wikidata says this, but volunteers edit it and it was not checked against the company's accounts.",
        source: sourceOf("wikidata", source.source_url),
        evidence: `total revenue (P2139): ${value}${unit ? ` ${unit}` : ""}${year ? `, ${year}` : ""}`,
        published: null,
        retrieved_at: source.retrieved_at,
        geographic_scope: company.name,
        reporting_period: year === null ? null : String(year),
        checked_against: [],
        notes: revenue.notes,
        figure: { metric: "revenue", value, unit: unit ?? "" },
      }),
    );
  }
  return result;
}

export function companyCalculations(figures: readonly Figure[], name: string): Calculation[] {
  const series = (metric: Figure["metric"]) => figures.filter((figure) => figure.metric === metric);
  const revenue = series("revenue");
  const calculations: Calculation[] = [];
  const points = revenue.map(({ period, value }) => ({ year: Number(period), value }));
  const growth = revenue[0] ? growthCalculation(`revenue, ${name}`, points, revenue[0].unit) : null;
  if (growth) calculations.push(growth);
  for (const metric of ["net_income", "operating_income"] as const) {
    const latest = series(metric)[0];
    // The same period and currency are needed, or the ratio would mean nothing.
    const sales = latest && revenue.find(({ period_note, unit }) => period_note === latest.period_note && unit === latest.unit);
    if (!latest || !sales || sales.value <= 0) continue;
    const margin = Number(((latest.value / sales.value) * 100).toFixed(2));
    calculations.push({
      name: `${latest.label} as a share of revenue, ${name}, ${latest.period}`,
      formula: `${latest.label.toLowerCase()} / revenue`,
      steps: [`${formatValue(latest.value, latest.unit)} / ${formatValue(sales.value, sales.unit)} = ${margin}%`],
      result: { value: margin, unit: "%" },
      status: "ESTIMATED",
      assumptions: [],
      limitations: ["Compare it only with companies that report in the same way."],
    });
  }
  return calculations;
}
