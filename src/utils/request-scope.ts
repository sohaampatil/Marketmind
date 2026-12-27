import { AsyncLocalStorage } from "node:async_hooks";
import type { ProviderErrorKind } from "./errors";

/** Cloudflare's free plan allows 50 outside requests for each question. A few are kept spare for retries. */
export const MAX_OUTSIDE_REQUESTS = 46;

interface Scope {
  /** Requests still running, so that two parts of one answer can share them. */
  running: Map<string, Promise<unknown>>;
  used: number;
  /** Counted for the logs only. Never includes what was searched for. */
  stats: RequestStats;
  /** For each source, the earliest time that the data used in this answer was actually fetched. */
  retrieved: Map<string, string>;
  /** Outside requests that failed for good, after any retries. */
  failures: SourceFailure[];
  /** For each provider, how much of its data was fetched now and how much was reused from memory. */
  freshness: Map<string, Freshness>;
  /** Older stored copies used because the source failed. */
  stale: StaleUse[];
  /** Failed operations whose data was then fetched live another way, from the same source. */
  recovered: Recovery[];
  /** When the question arrived, for the retry budget. */
  startedAt: number;
}

/** A stored copy older than 24 hours that was used only because the live request failed. */
export interface StaleUse {
  provider: string;
  operation: string;
  failure: ProviderErrorKind;
  fetched_at: string;
}

/** An operation that failed, but whose data was then fetched live another way. */
export interface Recovery {
  provider: string;
  operation: string;
  failure: ProviderErrorKind;
  recovered_by: string;
}

interface Freshness {
  live: number;
  reused: number;
  /** Of the reused copies, how many came from KV storage rather than memory. */
  stored: number;
  /** Of the reused copies, how many were stale stored copies used because the source failed. */
  stale: number;
  oldestReuse: string | null;
}

/** One failed operation, such as "Wikidata: company traits (SPARQL)". The message is safe to show users. */
export interface SourceFailure {
  provider: string;
  operation: string;
  failure: ProviderErrorKind;
  message: string;
}

export interface RequestStats {
  cache_hits: number;
  cache_misses: number;
  bytes: number;
  /** Requests made to each host. */
  hosts: Record<string, number>;
}

const storage = new AsyncLocalStorage<Scope>();

/**
 * Keeps track of outside requests for one tool call. This is never shared between callers:
 * Cloudflare does not let one caller wait for another caller's request.
 */
export const withRequestScope = <T>(work: () => Promise<T>): Promise<T> =>
  storage.getStore() ? work() : storage.run(
        { running: new Map(), used: 0, stats: { cache_hits: 0, cache_misses: 0, bytes: 0, hosts: {} }, retrieved: new Map(), failures: [], freshness: new Map(), stale: [], recovered: [], startedAt: Date.now() },
        work,
      );

export function shareRunning<T>(key: string, start: () => Promise<T>): Promise<T> {
  const scope = storage.getStore();
  if (!scope) return start();
  const existing = scope.running.get(key) as Promise<T> | undefined;
  if (existing) return existing;
  const work = start().finally(() => scope.running.delete(key));
  scope.running.set(key, work);
  return work;
}

/** Counts one outside request. Returns false if the limit for this question has been reached. */
export function useRequest(): boolean {
  const scope = storage.getStore();
  if (!scope) return true;
  if (scope.used >= MAX_OUTSIDE_REQUESTS) return false;
  scope.used += 1;
  return true;
}

export const requestsUsed = (): number => storage.getStore()?.used ?? 0;

/** Milliseconds since the question arrived, or 0 outside a question. */
export const questionAge = (now = Date.now()): number => {
  const scope = storage.getStore();
  return scope ? now - scope.startedAt : 0;
};

export const requestStats = (): RequestStats | null => storage.getStore()?.stats ?? null;

/** Remembers when a source's data was fetched, so a copy kept in memory is never dated as if it were new. */
export function noteRetrieval(source: string, at: string): void {
  const retrieved = storage.getStore()?.retrieved;
  if (!retrieved) return;
  const earlier = retrieved.get(source);
  if (!earlier || at < earlier) retrieved.set(source, at);
}

export const retrievalTime = (source: string): string | null => storage.getStore()?.retrieved.get(source) ?? null;

export function noteCache(hit: boolean): void {
  const stats = storage.getStore()?.stats;
  if (stats) stats[hit ? "cache_hits" : "cache_misses"] += 1;
}

export function noteDownload(host: string, bytes: number): void {
  const stats = storage.getStore()?.stats;
  if (!stats) return;
  stats.bytes += bytes;
  stats.hosts[host] = (stats.hosts[host] ?? 0) + 1;
}

/**
 * Failures inside a fallback route are held here, not reported straight away: if a stored copy then supplies the data,
 * nothing is missing, and the answer must not say that something is.
 */
const held = new AsyncLocalStorage<SourceFailure[]>();

/** Runs a fallback route, holding back the failures it records. Returns them with its result or error. */
export async function holdingFailures<T>(work: () => Promise<T>): Promise<{ value?: T; error?: unknown; failures: SourceFailure[] }> {
  const failures: SourceFailure[] = [];
  try {
    return { value: await held.run(failures, work), failures };
  } catch (error) {
    return { error, failures };
  }
}

/** Remembers a failure for the answer. The same failure of the same operation is listed once. */
export function noteFailure(failure: SourceFailure): void {
  const holding = held.getStore();
  if (holding) {
    holding.push(failure);
    return;
  }
  const failures = storage.getStore()?.failures;
  if (!failures) return;
  const isKnown = failures.some((other) => other.provider === failure.provider && other.operation === failure.operation && other.failure === failure.failure);
  if (!isKnown) failures.push(failure);
}

export const sourceFailures = (): SourceFailure[] => [...(storage.getStore()?.failures ?? [])];

const freshnessOf = (provider: string) => {
  const freshness = storage.getStore()?.freshness;
  if (!freshness) return null;
  let entry = freshness.get(provider);
  if (!entry) freshness.set(provider, (entry = { live: 0, reused: 0, stored: 0, stale: 0, oldestReuse: null }));
  return entry;
};

/** Notes that data from this provider was fetched during this request. */
export function noteLive(provider: string): void {
  const entry = freshnessOf(provider);
  if (entry) entry.live += 1;
}

/** Notes that data from this provider was reused from memory or storage, and when it was first fetched. */
export function noteReuse(provider: string, fetchedAt: string, from: "memory" | "storage" | "stale" = "memory"): void {
  const entry = freshnessOf(provider);
  if (!entry) return;
  entry.reused += 1;
  if (from !== "memory") entry.stored += 1;
  if (from === "stale") entry.stale += 1;
  if (!entry.oldestReuse || fetchedAt < entry.oldestReuse) entry.oldestReuse = fetchedAt;
}

export const dataFreshness = () =>
  [...(storage.getStore()?.freshness ?? new Map<string, Freshness>())]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([provider, { live, reused, stored, stale, oldestReuse }]) => ({ provider, live, reused, stored, stale, oldestReuse }));

/** Remembers that an older stored copy stood in for a failed request. Each operation is listed once, with its oldest copy. */
export function noteStale(use: StaleUse): void {
  const stale = storage.getStore()?.stale;
  if (!stale) return;
  const known = stale.find((other) => other.provider === use.provider && other.operation === use.operation);
  if (!known) stale.push({ ...use });
  else if (use.fetched_at < known.fetched_at) known.fetched_at = use.fetched_at;
}

export const staleUses = (): StaleUse[] => (storage.getStore()?.stale ?? []).map((use) => ({ ...use }));

/** Remembers that a failed operation's data was fetched live another way. Each operation is listed once. */
export function noteRecovery(recovery: Recovery): void {
  const recovered = storage.getStore()?.recovered;
  if (recovered && !recovered.some((other) => other.provider === recovery.provider && other.operation === recovery.operation)) recovered.push(recovery);
}

export const recoveries = (): Recovery[] => [...(storage.getStore()?.recovered ?? [])];
