import { AsyncLocalStorage } from "node:async_hooks";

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
  storage.getStore() ? work() : storage.run({ running: new Map(), used: 0, stats: { cache_hits: 0, cache_misses: 0, bytes: 0, hosts: {} }, retrieved: new Map() }, work);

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
