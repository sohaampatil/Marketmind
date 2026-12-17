import { SOURCES, type SourceId, isReady, sourceForHost } from "./registry";

interface Health {
  lastSuccess: string | null;
  lastFailure: string | null;
  lastProblem: string | null;
  failuresInARow: number;
}

/** Pauses are kept for each host, so trouble with Wikidata's search does not stop its other lookups. */
const nextAllowedAt = new Map<string, number>();
const hostFailures = new Map<string, number>();

const health = new Map<SourceId, Health>();
const FAILURES_BEFORE_PAUSE = 12;
const PAUSE_MS = 30_000;

const get = (id: SourceId): Health => {
  let entry = health.get(id);
  if (!entry) {
    entry = { lastSuccess: null, lastFailure: null, lastProblem: null, failuresInARow: 0 };
    health.set(id, entry);
  }
  return entry;
};

export function clearHealth(): void {
  health.clear();
  nextAllowedAt.clear();
  hostFailures.clear();
}

/** Remembers how a request went. The memory is short, because Cloudflare can clear it at any time. */
export function recordOutcome(host: string, problem: string | null): void {
  const source = sourceForHost(host);
  if (!source) return;
  const entry = get(source.id);
  const now = new Date();
  if (problem === null) {
    entry.lastSuccess = now.toISOString();
    entry.failuresInARow = 0;
    hostFailures.delete(host);
    return;
  }
  entry.lastFailure = now.toISOString();
  entry.lastProblem = problem;
  entry.failuresInARow += 1;
  // A clear "too many requests" counts for more than a dropped connection.
  const failures = (hostFailures.get(host) ?? 0) + (problem === "rate_limited" ? 4 : 1);
  hostFailures.set(host, failures);
  // Asking a busy or broken service again straight away only makes things worse.
  if (failures >= FAILURES_BEFORE_PAUSE) {
    nextAllowedAt.set(host, Math.max(nextAllowedAt.get(host) ?? 0, now.getTime() + PAUSE_MS));
  }
}

/**
 * Books the next turn for a source that wants a gap between requests. Returns how long to wait,
 * or null if the wait would be too long to be useful.
 */
export function bookTurn(host: string, maxWaitMs: number): number | null {
  const source = sourceForHost(host);
  if (!source) return 0;
  const now = Date.now();
  const wait = Math.max(0, (nextAllowedAt.get(host) ?? 0) - now);
  if (wait > maxWaitMs) return null;
  if (source.min_interval_ms) nextAllowedAt.set(host, now + wait + source.min_interval_ms);
  return wait;
}

export function healthReport() {
  return SOURCES.map((source) => {
    const entry = health.get(source.id);
    const status =
      source.integration === "unavailable"
        ? "unavailable"
        : !isReady(source)
          ? "needs_key"
          : !entry || (!entry.lastSuccess && !entry.lastFailure)
            ? "not_checked_yet"
            : entry.failuresInARow === 0
              ? "working"
              : entry.failuresInARow < 3 && entry.lastSuccess
                ? "unstable"
                : "failing";
    return {
      id: source.id,
      health: status,
      last_success: entry?.lastSuccess ?? null,
      last_failure: entry?.lastFailure ?? null,
      last_problem: entry?.failuresInARow ? entry.lastProblem : null,
    };
  });
}
