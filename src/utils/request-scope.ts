import { AsyncLocalStorage } from "node:async_hooks";

/** Cloudflare's free plan allows 50 outside requests for each question. A few are kept spare for retries. */
export const MAX_OUTSIDE_REQUESTS = 46;

interface Scope {
  /** Requests still running, so that two parts of one answer can share them. */
  running: Map<string, Promise<unknown>>;
  used: number;
}

const storage = new AsyncLocalStorage<Scope>();

/**
 * Keeps track of outside requests for one tool call. This is never shared between callers:
 * Cloudflare does not let one caller wait for another caller's request.
 */
export const withRequestScope = <T>(work: () => Promise<T>): Promise<T> =>
  storage.getStore() ? work() : storage.run({ running: new Map(), used: 0 }, work);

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
