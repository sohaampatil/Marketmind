import { attributionFor, type Figure } from "../data-sources/figure";
import { getSource, type SourceId } from "../data-sources/registry";
import { formatValue } from "./format";

/**
 * VERIFIED: the original publisher was read and says exactly this, or two official collections of statistics agree.
 * PARTIALLY_VERIFIED: one source was read and says this, but volunteers edit it, or it collects figures from others
 * and could not be compared with a second one.
 * ESTIMATED: the source marks it as an estimate or forecast, or it was calculated here.
 * INFERRED: worked out from signs by a fixed rule. No source says it directly.
 * UNVERIFIED: no evidence was read.
 * CONFLICTING: sources that should agree do not.
 */
export const VERIFICATION = ["VERIFIED", "PARTIALLY_VERIFIED", "ESTIMATED", "INFERRED", "UNVERIFIED", "CONFLICTING"] as const;
export type Verification = (typeof VERIFICATION)[number];

export interface Claim {
  id: string;
  claim: string;
  verification: Verification;
  /** Why it has that status, in plain words. */
  verification_reason: string;
  source: { name: string; url: string; attribution: string } | null;
  /** The source's own words or numbers. */
  evidence: string | null;
  published: string | null;
  retrieved_at: string | null;
  geographic_scope: string | null;
  reporting_period: string | null;
  /** Other sources that were compared with this one. */
  checked_against: { source: string; value: string; agrees: boolean; independent: boolean; url: string }[];
  notes: string[];
  /** The number behind the claim, for calculations. */
  figure?: { metric: string; value: number; unit: string };
}

type Draft = Omit<Claim, "id">;

/** Numbers the claims, and leaves out repeats. */
export class ClaimList {
  readonly claims: Claim[] = [];

  add(draft: Draft): Claim {
    const existing = this.claims.find(({ claim }) => claim === draft.claim);
    if (existing) return existing;
    const claim = { id: `C${this.claims.length + 1}`, ...draft };
    this.claims.push(claim);
    return claim;
  }
}

export const sourceOf = (id: SourceId, url: string) => ({ name: getSource(id).name, url, attribution: attributionFor(id) });

/** How far two figures may differ and still count as agreeing. Percentages are compared in points. */
export function agrees(a: number, b: number, unit: string): boolean {
  if (unit === "%") return Math.abs(a - b) <= 0.5;
  return Math.abs(a - b) <= 0.03 * Math.max(Math.abs(a), Math.abs(b));
}

/** Only figures for the same thing, place, period and unit can be compared. */
export const isComparable = (a: Figure, b: Figure) =>
  a.source_id !== b.source_id &&
  a.metric === b.metric &&
  a.scope === b.scope &&
  a.segment === b.segment &&
  a.period === b.period &&
  a.period_note === b.period_note &&
  a.unit === b.unit;

/** These collect figures from national offices and sometimes adjust them, so one alone can mislead. */
const COLLECTORS: ReadonlySet<SourceId> = new Set(["world_bank", "imf"]);
export const isCollected = ({ source_id, metric }: Pick<Figure, "source_id" | "metric">) =>
  COLLECTORS.has(source_id) || (source_id === "ilostat" && metric === "inflation");
export const NOT_COMPARED = "It could not be compared with a second source, and international collections sometimes differ.";

const INDEX_NOTE = "Inflation figures differ when offices use different price indexes. For European countries, the IMF often uses the harmonised European index, and not the national one.";

/** Turns a figure into a claim, after comparing it with every comparable figure from another source. */
export function claimFromFigure(figure: Figure, others: readonly Figure[] = []): Draft {
  const checked = others
    .filter((other) => isComparable(figure, other))
    .map((other) => ({
      source: getSource(other.source_id).name,
      value: formatValue(other.value, other.unit),
      agrees: agrees(figure.value, other.value, figure.unit),
      independent: other.origin !== figure.origin,
      url: other.source_url,
    }));
  const conflict = checked.filter((check) => !check.agrees);
  const { authority, name } = getSource(figure.source_id);
  const isOfficial = authority === "official" || authority === "regulatory";
  const confirmed = checked.some((check) => check.agrees && check.independent);

  let verification: Verification;
  let reason: string;
  if (conflict.length > 0) {
    verification = "CONFLICTING";
    reason = `${name} and ${conflict.map(({ source, value }) => `${source} (${value})`).join(", ")} give different figures for the same period.`;
  } else if (!isOfficial) {
    verification = "PARTIALLY_VERIFIED";
    reason = `${name} says this, but volunteers edit it, so check it with an official source.`;
  } else if (figure.basis !== "actual") {
    verification = "ESTIMATED";
    reason = figure.basis === "projection" ? `${name} forecast, not a measured result.` : `${name} estimate, or too recent to be final.`;
  } else if (isCollected(figure) && checked.length === 0) {
    verification = "PARTIALLY_VERIFIED";
    reason = `Read directly from ${name}. ${NOT_COMPARED}`;
  } else if (isCollected(figure)) {
    verification = "VERIFIED";
    reason = `${name} and ${checked.map(({ source }) => source).join(", ")} agree.${confirmed ? "" : " Both use national statistics, so this is not independent proof."}`;
  } else {
    verification = "VERIFIED";
    reason = confirmed ? `Read directly from ${name}, and confirmed by an independent source.` : `Read directly from ${name}, the publisher of the figure.`;
  }
  const what = figure.segment ? `${figure.label}, ${figure.segment}, ${figure.scope}` : `${figure.label}, ${figure.scope}`;
  const value = formatValue(figure.value, figure.unit);
  return {
    claim:
      conflict.length > 0
        ? `${what} (${figure.period}): sources disagree. ${name} says ${value}, ${conflict.map((other) => `${other.source} says ${other.value}`).join(", ")}.`
        : `${what}: ${value} (${figure.period}).`,
    verification,
    verification_reason: reason,
    source: sourceOf(figure.source_id, figure.source_url),
    evidence: figure.excerpt,
    published: figure.published,
    retrieved_at: figure.retrieved_at,
    geographic_scope: figure.scope,
    reporting_period: figure.period_note ? `${figure.period} (${figure.period_note})` : figure.period,
    checked_against: checked,
    notes: conflict.length > 0 && figure.metric === "inflation" ? [INDEX_NOTE] : figure.notes,
    figure: { metric: figure.metric, value: figure.value, unit: figure.unit },
  };
}

/** The share of claims that name a source and quote it. */
export function coverage(claims: readonly Claim[]) {
  const count = (status: Verification) => claims.filter(({ verification }) => verification === status).length;
  return {
    claims: claims.length,
    with_source_and_evidence: claims.filter(({ source, evidence }) => source && evidence).length,
    by_status: Object.fromEntries(VERIFICATION.map((status) => [status, count(status)])) as Record<Verification, number>,
  };
}
