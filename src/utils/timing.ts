import { AsyncLocalStorage } from "node:async_hooks";

/**
 * Times the parts of one request, for the logs. Only times and counts are kept, never what was asked.
 *
 * On Cloudflare, the clock only moves forward when the Worker waits for something outside it, such as a download.
 * Time spent computing therefore shows up in the next phase that waits, not in its own phase. Cloudflare's own log
 * gives the total processing time ("cpuTime") of each request. In Node the clock is exact.
 */
interface Timeline {
  start: number;
  marks: Record<string, number>;
  durations: Record<string, number>;
  external: { count: number; inFlight: number; since: number; waitMs: number };
  cache: { operations: number; ms: number };
}

const storage = new AsyncLocalStorage<Timeline>();

/**
 * Cloudflare runs the Worker in many copies ("isolates") and starts new ones when it likes. A new copy has to prepare
 * the code and patterns again, so the log says how many requests this copy has served, including this one. Cloudflare's
 * clock stands still while the code loads, so the copy's age is counted from its first request.
 */
const isolate = { firstRequestAt: 0, requests: 0 };

function countRequest(): void {
  if (isolate.requests++ === 0) isolate.firstRequestAt = Date.now();
}

export const withTimeline = <T>(work: () => T): T =>
  (countRequest(), storage).run({ start: performance.now(), marks: {}, durations: {}, external: { count: 0, inFlight: 0, since: 0, waitMs: 0 }, cache: { operations: 0, ms: 0 } }, work);

/** Notes the first time a point is reached, in milliseconds since the request arrived. */
export function mark(name: string): void {
  const timeline = storage.getStore();
  if (timeline && timeline.marks[name] === undefined) timeline.marks[name] = performance.now() - timeline.start;
}

/** Runs a step and adds its duration under this name. */
export function timed<T>(name: string, step: () => T): T {
  const timeline = storage.getStore();
  if (!timeline) return step();
  const started = performance.now();
  try {
    return step();
  } finally {
    timeline.durations[name] = (timeline.durations[name] ?? 0) + performance.now() - started;
  }
}

/** Counts time with at least one outside request running. Requests that overlap are counted once. */
export function externalStarted(): void {
  const timeline = storage.getStore();
  if (!timeline) return;
  timeline.external.count++;
  if (timeline.external.inFlight++ === 0) timeline.external.since = performance.now();
}

export function externalEnded(): void {
  const timeline = storage.getStore();
  if (!timeline || timeline.external.inFlight === 0) return;
  if (--timeline.external.inFlight === 0) timeline.external.waitMs += performance.now() - timeline.external.since;
}

/** Times one cache lookup or update. */
export function timedCache<T>(step: () => T): T {
  const timeline = storage.getStore();
  if (!timeline) return step();
  const started = performance.now();
  try {
    return step();
  } finally {
    timeline.cache.operations++;
    timeline.cache.ms += performance.now() - started;
  }
}

const round = (ms: number | undefined) => (ms === undefined ? null : Math.round(ms * 10) / 10);

/**
 * The phases of the request, in milliseconds. "to_tool" is from the arrival of the request to the start of the tool,
 * which covers reading the request, building the MCP server, reading the MCP message and checking the input.
 */
export function timingSummary(): Record<string, unknown> | null {
  const timeline = storage.getStore();
  if (!timeline) return null;
  const { marks, durations, external, cache } = timeline;
  const total = performance.now() - timeline.start;
  const between = (from: string, to: string) => (marks[from] !== undefined && marks[to] !== undefined ? marks[to]! - marks[from]! : undefined);
  return {
    isolate_request: isolate.requests,
    isolate_age_s: Math.round((Date.now() - isolate.firstRequestAt) / 1000),
    total_ms: round(total),
    access_check_ms: round(marks.access_checked),
    read_request_ms: round(between("access_checked", "request_read")),
    server_setup_ms: round(durations.server_setup),
    to_tool_ms: round(between("request_read", "tool_started")),
    research_ms: round(between("tool_started", "research_done")),
    external: { requests: external.count, wait_ms: round(external.waitMs) },
    cache: { operations: cache.operations, ms: round(cache.ms) },
    ai_ms: 0,
    format_ms: round(durations.format),
    after_tool_ms: marks.tool_done === undefined ? null : round(total - marks.tool_done),
  };
}
