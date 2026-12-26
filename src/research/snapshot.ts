import { readValue, keepValue } from "../utils/store";

/**
 * Records what a ranked list was built from, so that a later answer to the same question can say whether its list
 * changed, and why. Each source gets a fingerprint of the data that was used from it. If a list changes while every
 * fingerprint stays the same, MarketMind itself gave a different answer from the same data, which should never happen.
 * If a fingerprint changed, the source changed, and the answer says which one and how it moved the ranking.
 */

/** The first 16 hexadecimal characters of the SHA-256 hash of the data, written with sorted keys. */
export async function fingerprint(value: unknown): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(stableJson(value)));
  return [...new Uint8Array(digest)].slice(0, 8).map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

/** JSON with object keys sorted and maps and sets written as sorted lists, so the same data always gives the same text. */
export function stableJson(value: unknown): string {
  return JSON.stringify(normalise(value));
}

function normalise(value: unknown): unknown {
  if (value instanceof Map) return [...value].map(([key, item]) => [String(key), normalise(item)]).sort(([a], [b]) => String(a).localeCompare(String(b)));
  if (value instanceof Set) return [...value].map(normalise).sort();
  if (Array.isArray(value)) return value.map(normalise);
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).filter(([, item]) => item !== undefined).sort(([a], [b]) => a.localeCompare(b)).map(([key, item]) => [key, normalise(item)]));
  }
  return value;
}

/** One source used for a list: where it is, when it was fetched, how many items it gave, and their fingerprint. */
export interface SourceRecord {
  source: string;
  url: string | null;
  /** When the data was fetched, if known. Null where it came from several requests or was reused from memory. */
  retrieved_at: string | null;
  items: number;
  fingerprint: string;
  /** For sources whose order matters, the Wikidata ids in the source's own order. */
  ordered_ids?: string[];
}

/** The signals that decided one entry's place, as shown in the answer. */
export type Signals = Record<string, number | boolean | null>;

export interface ListSnapshot {
  answered_at: string;
  /**
   * The version of MarketMind's method for building the list. A list built by another version can differ for that
   * reason alone, so such a change is reported as method_changed, not blamed on the sources. Missing in older snapshots.
   */
  method?: string;
  sources: Record<string, SourceRecord>;
  /** The list, in order. */
  result: { id: string; name: string }[];
  /** Signals for the listed entries and for the next ones that were checked, so a dropped entry can be explained. */
  signals: Record<string, Signals>;
  /**
   * The entries left out, with the reason given for each. A company that moves out of the list, or out of left_out, or
   * is left out for another reason, is a change even when the list itself is the same. Missing in older snapshots.
   */
  excluded?: { id: string; name: string; reason: string }[];
  /** For each listed entry, how it was classified: confidence, relationship and ownership role. Missing in older snapshots. */
  classes?: Record<string, Record<string, string | null>>;
}

/**
 * details_changed: the list is the same, in the same order, but the entries left out, their reasons, or how a listed
 * entry is classified changed.
 */
export type Verdict = "first_answer" | "no_change" | "details_changed" | "source_changed" | "method_changed" | "unexplained_change" | "not_comparable";

export interface ChangeReport {
  verdict: Verdict;
  explanation: string;
  previous_answer_at: string | null;
  entries_added: { name: string; wikidata_id: string; rank: number }[];
  entries_removed: { name: string; wikidata_id: string; previous_rank: number }[];
  entries_moved: { name: string; wikidata_id: string; previous_rank: number; rank: number }[];
  /** Sources whose data differs from last time. */
  changed_sources: string[];
  /** For entries that were added, removed or moved: the signals that changed. */
  signal_changes: { name: string; wikidata_id: string; signal: string; before: number | boolean | null; after: number | boolean | null }[];
  /** Wikidata ids listed more than once. Always empty unless something is wrong. */
  duplicates: string[];
  /** Entries left out now that were not left out last time, and the other way round. */
  exclusions_added: { name: string; wikidata_id: string; reason: string }[];
  exclusions_removed: { name: string; wikidata_id: string; previous_reason: string }[];
  /** Entries left out both times, for a different reason. */
  exclusion_reasons_changed: { name: string; wikidata_id: string; before: string; after: string }[];
  /** Listed entries whose confidence, relationship or ownership role changed. */
  classification_changes: { name: string; wikidata_id: string; field: string; before: string | null; after: string | null }[];
}

const empty = (verdict: Verdict, explanation: string, previous: ListSnapshot | null, duplicates: string[]): ChangeReport => ({
  verdict,
  explanation,
  previous_answer_at: previous?.answered_at ?? null,
  entries_added: [],
  entries_removed: [],
  entries_moved: [],
  changed_sources: [],
  signal_changes: [],
  duplicates,
  exclusions_added: [],
  exclusions_removed: [],
  exclusion_reasons_changed: [],
  classification_changes: [],
});

/** What changed in the entries left out and in how listed entries are classified. Empty if the earlier answer did not record them. Pure. */
export function compareDetails(previous: ListSnapshot, current: ListSnapshot): Pick<ChangeReport, "exclusions_added" | "exclusions_removed" | "exclusion_reasons_changed" | "classification_changes"> {
  const before = new Map((previous.excluded ?? []).map((entry) => [entry.id, entry]));
  const after = new Map((current.excluded ?? []).map((entry) => [entry.id, entry]));
  const canCompareExclusions = previous.excluded !== undefined && current.excluded !== undefined;
  const classification_changes = previous.classes && current.classes
    ? current.result.flatMap(({ id, name }) => {
        const [was, now] = [previous.classes![id], current.classes![id]];
        if (!was || !now) return [];
        return Object.keys({ ...was, ...now }).sort().filter((field) => (was[field] ?? null) !== (now[field] ?? null)).map((field) => ({ name, wikidata_id: id, field, before: was[field] ?? null, after: now[field] ?? null }));
      })
    : [];
  if (!canCompareExclusions) return { exclusions_added: [], exclusions_removed: [], exclusion_reasons_changed: [], classification_changes };
  return {
    exclusions_added: [...after.values()].filter(({ id }) => !before.has(id)).map(({ id, name, reason }) => ({ name, wikidata_id: id, reason })),
    exclusions_removed: [...before.values()].filter(({ id }) => !after.has(id)).map(({ id, name, reason }) => ({ name, wikidata_id: id, previous_reason: reason })),
    exclusion_reasons_changed: [...after.values()].flatMap(({ id, name, reason }) => {
      const was = before.get(id);
      return was && was.reason !== reason ? [{ name, wikidata_id: id, before: was.reason, after: reason }] : [];
    }),
    classification_changes,
  };
}

const detailCount = (report: Pick<ChangeReport, "exclusions_added" | "exclusions_removed" | "exclusion_reasons_changed" | "classification_changes">) =>
  report.exclusions_added.length + report.exclusions_removed.length + report.exclusion_reasons_changed.length + report.classification_changes.length;

/** One sentence that names what changed besides the list. */
function describeDetails(report: Pick<ChangeReport, "exclusions_added" | "exclusions_removed" | "exclusion_reasons_changed" | "classification_changes">): string {
  const names = (items: { name: string }[]) => items.map(({ name }) => name).join(", ");
  return [
    report.exclusions_added.length > 0 ? `now left out: ${names(report.exclusions_added)}` : "",
    report.exclusions_removed.length > 0 ? `no longer left out: ${names(report.exclusions_removed)}` : "",
    report.exclusion_reasons_changed.length > 0 ? `left out for another reason: ${names(report.exclusion_reasons_changed)}` : "",
    report.classification_changes.length > 0 ? `classified differently: ${[...new Set(report.classification_changes.map(({ name }) => name))].join(", ")}` : "",
  ].filter(Boolean).join("; ");
}

/**
 * Compares this list with the last one given for the same question. Only lists built with every source working, and
 * no stale data, are compared, because a failed source changes a list without the data having changed.
 */
export function compareSnapshots(previous: ListSnapshot | null, current: ListSnapshot, isComparable: boolean): ChangeReport {
  const ids = current.result.map(({ id }) => id);
  const duplicates = [...new Set(ids.filter((id, index) => ids.indexOf(id) !== index))];
  if (!isComparable) {
    return empty("not_comparable", "A source failed or stale data was used, so this list is not compared with earlier ones and is not kept for comparison.", previous, duplicates);
  }
  if (!previous) return empty("first_answer", "No earlier answer to this question is kept, so there is nothing to compare with. This one is kept for 30 days.", null, duplicates);

  const changedSources = Object.keys({ ...previous.sources, ...current.sources })
    .filter((name) => previous.sources[name]?.fingerprint !== current.sources[name]?.fingerprint)
    .sort();
  const rankIn = (list: ListSnapshot["result"], id: string) => list.findIndex((entry) => entry.id === id) + 1;
  const added = current.result.flatMap(({ id, name }, index) => (rankIn(previous.result, id) === 0 ? [{ name, wikidata_id: id, rank: index + 1 }] : []));
  const removed = previous.result.flatMap(({ id, name }, index) => (rankIn(current.result, id) === 0 ? [{ name, wikidata_id: id, previous_rank: index + 1 }] : []));
  const moved = current.result.flatMap(({ id, name }, index) => {
    const before = rankIn(previous.result, id);
    return before > 0 && before !== index + 1 ? [{ name, wikidata_id: id, previous_rank: before, rank: index + 1 }] : [];
  });
  const signalChanges = [...added, ...removed, ...moved].flatMap(({ name, wikidata_id }) => {
    const [before, after] = [previous.signals[wikidata_id] ?? {}, current.signals[wikidata_id] ?? {}];
    return Object.keys({ ...before, ...after })
      .filter((signal) => signal !== "score" && (before[signal] ?? null) !== (after[signal] ?? null))
      .sort()
      .map((signal) => ({ name, wikidata_id, signal, before: before[signal] ?? null, after: after[signal] ?? null }));
  });
  const details = compareDetails(previous, current);
  const report = { ...empty("no_change", "", previous, duplicates), entries_added: added, entries_removed: removed, entries_moved: moved, changed_sources: changedSources, signal_changes: signalChanges, ...details };

  const listChanged = added.length + removed.length + moved.length > 0;
  const unrecorded = previous.excluded === undefined ? " The earlier answer did not record the entries left out, so they could not be compared." : "";
  const methodChanged = (previous.method ?? null) !== (current.method ?? null);
  // MarketMind's own change comes first, even when a source changed too: SunExpress moved out of left_out on
  // 2026-12-26 because of a code change, while Wikipedia's data also changed, and the report blamed Wikipedia.
  if (!listChanged && detailCount(details) > 0 && methodChanged) {
    const sources = changedSources.length > 0 ? ` Data from ${changedSources.join(", ")} also changed.` : "";
    return { ...report, verdict: "method_changed", explanation: `The list is the same as last time, but ${describeDetails(details)}. MarketMind's method for building this list changed since the last answer (from ${previous.method ?? "an earlier version"} to ${current.method ?? "an unnamed version"}), so the change may come from that.${sources}` };
  }
  if (!listChanged && detailCount(details) > 0) {
    const cause = changedSources.length > 0 ? ` Data from ${changedSources.join(", ")} changed.` : " Every source gave the same data, so this should not happen; please report it.";
    return { ...report, verdict: "details_changed", explanation: `The list is the same as last time, but ${describeDetails(details)}.${cause}` };
  }
  if (!listChanged) {
    const method = methodChanged ? ` MarketMind's method changed (from ${previous.method ?? "an earlier version"} to ${current.method ?? "an unnamed version"}), but that did not change this answer.` : "";
    return { ...report, verdict: "no_change", explanation: (changedSources.length > 0 ? `The list is the same as last time, although data from ${changedSources.join(", ")} changed.` : "The list and every source are the same as last time.") + method + unrecorded };
  }
  if (methodChanged) {
    const sources = changedSources.length > 0 ? ` Data from ${changedSources.join(", ")} also changed.` : "";
    return { ...report, verdict: "method_changed", explanation: `MarketMind's method for building this list changed since the last answer (from ${previous.method ?? "an earlier version"} to ${current.method ?? "an unnamed version"}), so the change may come from that.${sources}` };
  }
  if (changedSources.length > 0) {
    return { ...report, verdict: "source_changed", explanation: `The list changed because data from ${changedSources.join(", ")} changed since the last answer. signal_changes shows how that moved each entry.` };
  }
  return { ...report, verdict: "unexplained_change", explanation: "The list changed although every source gave the same data. This should not happen; please report it." };
}

/**
 * One change between two answers to the same question, kept in the question's history. Only what changed is kept: the
 * sources whose data differs, with their addresses, fetch times and fingerprints before and after; the entries that were
 * added, removed or moved, with their ranks before and after; and the signals that changed for them, as evidence.
 */
export interface ChangeEvent {
  detected_at: string;
  previous_answer_at: string;
  /**
   * "list_changed": the list itself changed. "details_changed": the list stayed the same, but the entries left out,
   * their reasons, or a listed entry's classification changed. "sources_changed": only a source changed.
   */
  nature: "list_changed" | "details_changed" | "sources_changed";
  verdict: Verdict;
  sources: {
    source: string;
    url: string | null;
    before: { retrieved_at: string | null; fingerprint: string; items: number } | null;
    after: { retrieved_at: string | null; fingerprint: string; items: number } | null;
  }[];
  entities: { wikidata_id: string; name: string; change: "added" | "removed" | "moved"; previous_rank: number | null; rank: number | null }[];
  evidence: ChangeReport["signal_changes"];
  /** Changes in the entries left out and in classifications. Missing in events recorded before they were compared. */
  details?: Pick<ChangeReport, "exclusions_added" | "exclusions_removed" | "exclusion_reasons_changed" | "classification_changes">;
}

/** Builds the history entry for a comparison, or null if nothing changed. Pure. */
export function changeEvent(previous: ListSnapshot, current: ListSnapshot, report: ChangeReport): ChangeEvent | null {
  if (report.verdict === "not_comparable" || report.verdict === "first_answer" || report.changed_sources.length + report.entries_added.length + report.entries_removed.length + report.entries_moved.length + detailCount(report) === 0) return null;
  const side = (record: SourceRecord | undefined) => (record ? { retrieved_at: record.retrieved_at, fingerprint: record.fingerprint, items: record.items } : null);
  return {
    detected_at: current.answered_at,
    previous_answer_at: previous.answered_at,
    // From what changed, not from the verdict: a change only in the entries left out can be method_changed.
    nature: report.entries_added.length + report.entries_removed.length + report.entries_moved.length > 0 ? "list_changed" : detailCount(report) > 0 ? "details_changed" : "sources_changed",
    verdict: report.verdict,
    sources: report.changed_sources.map((name) => ({
      source: name,
      url: current.sources[name]?.url ?? previous.sources[name]?.url ?? null,
      before: side(previous.sources[name]),
      after: side(current.sources[name]),
    })),
    entities: [
      ...report.entries_added.map(({ wikidata_id, name, rank }) => ({ wikidata_id, name, change: "added" as const, previous_rank: null, rank })),
      ...report.entries_removed.map(({ wikidata_id, name, previous_rank }) => ({ wikidata_id, name, change: "removed" as const, previous_rank, rank: null })),
      ...report.entries_moved.map(({ wikidata_id, name, previous_rank, rank }) => ({ wikidata_id, name, change: "moved" as const, previous_rank, rank })),
    ],
    evidence: report.signal_changes,
    details: { exclusions_added: report.exclusions_added, exclusions_removed: report.exclusions_removed, exclusion_reasons_changed: report.exclusion_reasons_changed, classification_changes: report.classification_changes },
  };
}

/** How many changes are kept for one question, newest first, and for how long after the last one. */
export const MAX_HISTORY = 20;
const HISTORY_TTL_S = 180 * 24 * 60 * 60;
/** How many of the latest changes an answer shows. */
const SHOWN_HISTORY = 5;

export interface History {
  events: ChangeEvent[];
}

/** Adds an event to a history, newest first, keeping at most 20. Pure. */
export const addEvent = (history: History | null, event: ChangeEvent): History => ({ events: [event, ...(history?.events ?? [])].slice(0, MAX_HISTORY) });

const SNAPSHOT_TTL_S = 30 * 24 * 60 * 60;
/** An unchanged snapshot is written again after this long, so it does not expire while the question is still asked. */
const REWRITE_AFTER_MS = 12 * 60 * 60 * 1000;

/**
 * Compares with the last kept list for this question, then keeps this one if it may be compared later. Without
 * storage (local tests, a store that cannot be read) there is no earlier list, and nothing is kept.
 */
export async function compareWithPrevious(key: string, current: ListSnapshot, isComparable: boolean): Promise<ChangeReport & { history: { changes_kept: number; latest: ChangeEvent[] } }> {
  const id = await fingerprint(key);
  const storeKey = `snapshot:${id}`;
  const historyKey = `history:${id}`;
  const [previous, history] = await Promise.all([readValue<ListSnapshot>(storeKey), readValue<History>(historyKey)]);
  const report = compareSnapshots(previous, current, isComparable);
  const isOld = !previous || Date.parse(current.answered_at) - Date.parse(previous.answered_at) >= REWRITE_AFTER_MS;
  // A new method is kept even when the answer is the same, or a later change in the data would be blamed on the method.
  const differs = report.verdict !== "no_change" || report.changed_sources.length > 0 || (previous?.method ?? null) !== (current.method ?? null);
  if (isComparable && (differs || isOld)) keepValue(storeKey, current, SNAPSHOT_TTL_S);
  // History is written only when something changed, so an unchanged question costs no writes.
  const event = previous && isComparable ? changeEvent(previous, current, report) : null;
  const updated = event ? addEvent(history, event) : history;
  if (event) keepValue(historyKey, updated, HISTORY_TTL_S);
  return { ...report, history: { changes_kept: updated?.events.length ?? 0, latest: (updated?.events ?? []).slice(0, SHOWN_HISTORY) } };
}
