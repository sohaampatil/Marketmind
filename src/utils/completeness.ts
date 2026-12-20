import { dataFreshness, type Recovery, recoveries, type SourceFailure, sourceFailures, type StaleUse, staleUses } from "./request-scope";

/**
 * How complete the evidence behind an answer is. One state is given, the most serious that applies:
 * NO_RELIABLE_DATA: every source answered, but none had evidence for this.
 * INCOMPLETE: at least one source failed, so evidence may be missing.
 * STALE: a source failed, and a stored copy of its reply, older than 24 hours, was used in its place.
 * CONFLICTING: sources that should agree do not.
 * UNVERIFIED: something in the answer could not be checked against a source.
 * PARTIAL: every source answered, but some of what was asked for is not available.
 * COMPLETE: every source answered, and everything asked for was found.
 */
export const COMPLETENESS = ["COMPLETE", "PARTIAL", "INCOMPLETE", "STALE", "CONFLICTING", "UNVERIFIED", "NO_RELIABLE_DATA"] as const;
export type Completeness = (typeof COMPLETENESS)[number];

export interface EvidenceCompleteness {
  state: Completeness;
  reason: string;
  /** Each outside operation that failed after retries, with the provider that failed. Empty if none did. */
  failed_operations: SourceFailure[];
  /** Operations that failed live, for which a stored copy older than 24 hours (and at most 7 days) was used instead. */
  stale_operations: StaleUse[];
  /** Operations that failed, but whose data was then fetched live from the same source another way. They are not failures. */
  recovered_operations: Recovery[];
  /** For each provider used, whether its data was fetched now or reused from memory, and from when. */
  data_freshness: { provider: string; state: "live" | "reused_from_memory" | "reused_from_storage" | "live_and_reused" | "includes_stale_copy"; reused_data_fetched_at: string | null }[];
  stale_data: string;
}

/** Statuses that mean nothing was found. */
const NOTHING = new Set(["company_not_found", "none_found", "industry_unknown", "insufficient_evidence", "not_available", "no_data", "not_enough_companies", "not_found"]);
/** Statuses that mean some of the evidence is missing. */
const GAPS = new Set(["partial_evidence", "only_unofficial", "incomplete"]);
/** Tools that describe the server itself, not research evidence. */
const ABOUT_THE_SERVER = new Set(["status", "list_data_sources"]);

type Data = Record<string, unknown>;
const list = (value: unknown): Data[] => (Array.isArray(value) ? (value as Data[]) : []);

/** Counts parts of the answer marked "unknown", such as a profile section with no source, a few levels deep. */
function unknownParts(value: unknown, depth = 0): number {
  if (depth > 3 || value === null || typeof value !== "object") return 0;
  if (Array.isArray(value)) return value.reduce((sum: number, item) => sum + unknownParts(item, depth + 1), 0);
  const own = (value as Data).status === "unknown" ? 1 : 0;
  return own + Object.values(value as Data).reduce((sum: number, item) => sum + unknownParts(item, depth + 1), 0);
}

export interface Signals {
  nothing: boolean;
  conflicting: boolean;
  unverified: boolean;
  gaps: number;
  estimateFromInputs: boolean;
}

/** Reads the signs of missing, conflicting or unchecked evidence that the tools already give. */
export function signalsOf(data: Data): Signals {
  const status = typeof data.status === "string" ? data.status : "";
  const claims = list(data.claims);
  const results = list(data.results);
  const verifications = [...claims, ...results].map(({ verification }) => verification);
  const inferredOnly = claims.length > 0 && claims.every(({ verification }) => verification === "INFERRED" || verification === "UNVERIFIED");
  return {
    nothing: NOTHING.has(status),
    conflicting: verifications.includes("CONFLICTING") || list(data.conflicts).length > 0,
    unverified: verifications.includes("UNVERIFIED") || inferredOnly,
    gaps: list(data.not_available).length + (GAPS.has(status) || data.completeness === "incomplete" ? 1 : 0) + unknownParts(data),
    // The market-size calculator works only from the numbers it is given.
    estimateFromInputs: status === "ESTIMATED" && Array.isArray(data.methods),
  };
}

function decide(tool: string, signals: Signals, failures: readonly SourceFailure[], stale: readonly StaleUse[] = []): { state: Completeness; reason: string } {
  const failedText = failures.map(({ provider, operation }) => `${provider} (${operation})`).join(", ");
  const staleText = stale.map(({ provider, operation, fetched_at }) => `${provider} (${operation}, copy fetched ${fetched_at})`).join(", ");
  const staleReason = `${staleText} failed live, so a stored copy older than 24 hours was used. That data may be out of date; ask again later for current data.`;
  if (ABOUT_THE_SERVER.has(tool)) return { state: "COMPLETE", reason: "This describes the server itself, not research evidence." };
  if (signals.estimateFromInputs) {
    return { state: "UNVERIFIED", reason: "The result is calculated only from the inputs given, which MarketMind did not check. It is an estimate." };
  }
  if (signals.nothing) {
    return failures.length > 0
      ? { state: "INCOMPLETE", reason: `No evidence was found, but ${failedText} failed, so this does not show that none exists. Try again in a minute.` }
      : stale.length > 0
        ? { state: "STALE", reason: `No evidence was found. ${staleReason}` }
        : { state: "NO_RELIABLE_DATA", reason: "Every source answered, but none had reliable evidence for this." };
  }
  if (failures.length > 0) {
    return { state: "INCOMPLETE", reason: `${failedText} failed, so some evidence may be missing. Where another source covered the gap, the answer says so.` };
  }
  if (stale.length > 0) return { state: "STALE", reason: staleReason };
  if (signals.conflicting) return { state: "CONFLICTING", reason: "Sources disagree on at least one point. Give every figure that is shown." };
  if (signals.unverified) return { state: "UNVERIFIED", reason: "At least one statement could not be checked against a source, or rests only on inference." };
  if (signals.gaps > 0) return { state: "PARTIAL", reason: "Every source answered, but some of what was asked for is not available." };
  return { state: "COMPLETE", reason: "Every source answered, and everything asked for was found." };
}

/** Describes the evidence behind one tool's answer, from the answer and the record of this request. */
export function evidenceCompleteness(tool: string, data: Data): EvidenceCompleteness {
  const failures = sourceFailures();
  const stale = ABOUT_THE_SERVER.has(tool) ? [] : staleUses();
  return {
    ...decide(tool, signalsOf(data), failures, stale),
    failed_operations: failures,
    stale_operations: stale,
    recovered_operations: recoveries(),
    data_freshness: dataFreshness().map(({ provider, live, reused, stored, stale: staleCopies, oldestReuse }) => ({
      provider,
      state: staleCopies > 0 ? "includes_stale_copy" : reused === 0 ? "live" : live > 0 ? "live_and_reused" : stored > 0 ? "reused_from_storage" : "reused_from_memory",
      reused_data_fetched_at: oldestReuse,
    })),
    stale_data: stale.length > 0
      ? "Yes: see stale_operations. Those stored Wikidata copies are older than 24 hours and were used only because Wikidata failed. No copy older than 7 days is ever used."
      : "None. Copies kept in memory expire after 15 minutes to 24 hours, depending on the source, and stored copies of Wikidata replies are used for 24 hours. An older stored copy, up to 7 days, is used only if Wikidata fails, and the answer then says so.",
  };
}
