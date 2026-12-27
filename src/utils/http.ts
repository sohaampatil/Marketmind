import { bookTurn, openBreaker, recordOutcome, resetBreaker, tripBreaker } from "../data-sources/health";
import { readSetting, sourceForHost } from "../data-sources/registry";
import { ProviderError, type ProviderErrorKind, toSafeMessage } from "./errors";
import { noteDownload, noteFailure, type SourceFailure, noteLive, noteRecovery, noteRetrieval, noteReuse, noteStale, holdingFailures, questionAge, shareRunning, useRequest } from "./request-scope";
import { keepReply, readStored, type StoredReply } from "./store";
import { externalEnded, externalStarted } from "./timing";

/**
 * Tells each service which app is calling. Wikidata and Wikipedia allow about 10 requests a minute
 * without a contact, and 200 with one, so they are given the project's public page.
 */
function userAgentFor(host: string): string {
  // The SEC asks for a contact address. It is sent there only, and only if it has been set.
  const secContact = host === "data.sec.gov" ? readSetting("SEC_CONTACT_EMAIL") : null;
  const contact = secContact ?? (/\.(wikidata|wikipedia)\.org$/.test(host)
    ? "https://github.com/sohaampatil/Marketmind"
    : "business research prototype");
  return `MarketMind-MCP-bot/0.2 (${contact})`;
}

const DEFAULT_TIMEOUT_MS = 15_000;
/**
 * Lookups on these hosts normally take under a second, but the first one sometimes hangs.
 * Giving up early and trying again is quicker than waiting.
 */
const QUICK_HOSTS = new Set(["www.wikidata.org", "en.wikipedia.org"]);
const QUICK_TIMEOUT_MS = 7_000;
const DEFAULT_MAX_BYTES = 1_000_000;
/**
 * How long a request with a fallback route is given. In a sample of 22 query-service requests, 15 of the 20 that
 * answered did so within 6 seconds and 17 within 11 (benchmark/investigation/wdqs-latency-sample.json); 2 never answered.
 * Past 8 seconds, the fallback, which usually answers in 1 to 2 seconds, is the quicker way to the same data.
 */
export const FALLBACK_TIMEOUT_MS = 8_000;
/**
 * Once a question has run this long, a failure is not retried: it goes straight to its fallback or stored copy, or is
 * reported, so a partial answer that says what is missing comes back instead of a much later one.
 */
export const RETRY_BUDGET_MS = 20_000;
/** A failure that is usually brief is tried at most this many times in all. */
export const MAX_ATTEMPTS = 3;
/**
 * A timed-out lookup has already waited 7 seconds, so it is tried only once more. Three tries after timeouts would make
 * one step wait about 22 seconds, and answers that take several steps could run past the time AI apps wait.
 */
export const MAX_ATTEMPTS_AFTER_TIMEOUT = 2;
const BASE_DELAY_MS = 400;
const MAX_DELAY_MS = 3_000;
/** How long to wait for a turn with a source that limits how often it can be asked. */
const MAX_TURN_WAIT_MS = 8_000;

/** A failure that is often gone a moment later, such as a dropped connection. */
class TemporaryError extends ProviderError {
  /** The shortest wait before trying again, when the source asks for one. */
  waitMs = 0;
}

/**
 * The wait before the next try: it doubles each time, up to a limit, and half of it is random, so that many
 * requests that failed together do not all come back at the same moment.
 */
export function retryDelay(attempt: number, minimumMs = 0, random: () => number = Math.random): number {
  const ceiling = Math.min(MAX_DELAY_MS, BASE_DELAY_MS * 2 ** (attempt - 1));
  return Math.max(minimumMs, Math.round(ceiling / 2 + (random() * ceiling) / 2));
}

/**
 * Names what a request was for, such as "category search", so an answer can say exactly what failed.
 * It never includes what was searched for.
 */
export function describeOperation(url: URL): string {
  const params = url.searchParams;
  const prop = params.get("prop") ?? "";
  const search = params.get("srsearch") ?? params.get("gsrsearch") ?? "";
  if (url.hostname === "www.wikidata.org") {
    if (params.get("action") === "wbsearchentities") return "name search";
    if (params.get("list") === "search") return "category search";
    if (params.get("action") === "wbgetentities") return params.get("props") === "sitelinks" ? "Wikipedia title lookup" : "entity lookup";
    return "API request";
  }
  if (url.hostname === "query.wikidata.org") return "SPARQL query";
  if (url.hostname === "en.wikipedia.org") {
    if (search.startsWith("morelike:")) return "similar-article search";
    if (params.get("list") === "search" || params.get("generator") === "search") return "article search";
    if (prop.includes("extracts")) return params.has("exintro") ? "article introductions" : "full article text";
    if (prop.includes("links")) return "links between articles";
    return prop.includes("pageprops") ? "article lookup" : "API request";
  }
  return "data request";
}

/** A source that asks for a longer pause than this is left alone. */
const MAX_POLITE_WAIT_S = 3;

export class BodyTooLargeError extends Error {}

/** Reads text, but stops as soon as it passes the size limit. */
export async function readLimitedText(
  body: ReadableStream<Uint8Array> | null,
  maxBytes: number,
): Promise<string> {
  if (!body) return "";
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let size = 0;
  let text = "";
  while (true) {
    const { done, value } = await reader.read();
    if (done) return text + decoder.decode();
    size += value.byteLength;
    if (size > maxBytes) {
      await reader.cancel();
      throw new BodyTooLargeError();
    }
    text += decoder.decode(value, { stream: true });
  }
}

export interface FetchJsonOptions {
  provider: string;
  /** What the request is for, as shown to users when it fails. Worked out from the address if left out. */
  operation?: string;
  init?: { method?: string; headers?: Record<string, string>; body?: string };
  timeoutMs?: number;
  maxBytes?: number;
  /**
   * Another live route to the same data from the same source, tried if this request fails for good. It must return a
   * reply of the same shape, built only from what the source returned, or throw.
   */
  fallback?: { name: string; run: () => Promise<unknown> };
}

/**
 * Fetches JSON from an approved source, with a time limit, a size limit and clear errors.
 * Tries up to three times in all after a dropped connection or a server error, and twice after a quick lookup that hangs,
 * waiting longer each time, but makes no new tries once the question has run 20 seconds. A request with a fallback
 * route gets 8 seconds instead of 15, and a host that failed in the last minute is skipped (see health.ts). After a rate limit it tries again only if the source itself says that it will be ready within three seconds.
 * A failure that remains is recorded for the answer, with the provider and the operation.
 */
export function fetchJson(url: URL, options: FetchJsonOptions): Promise<unknown> {
  // Two parts of one answer often need the same thing at the same time, so they share one request.
  return shareRunning(`${url.href} ${options.init?.body ?? ""}`, () => fetchWithRetry(url, options));
}

async function fetchWithRetry(url: URL, options: FetchJsonOptions): Promise<unknown> {
  const operation = options.operation ?? describeOperation(url);
  const body = options.init?.body ?? "";
  // A Wikidata reply kept in the last 24 hours is used as it was, with the time it was fetched.
  // An older one, up to 7 days, is kept back in case the live request fails.
  const stored = await readStored(url, body);
  if (stored?.fresh) {
    noteReuse(options.provider, stored.fetchedAt, "storage");
    noteRetrieval(options.provider, stored.fetchedAt);
    return stored.data;
  }
  // A host that failed in the last minute is not asked again: its fallback route or stored copy is used at once.
  const skipped = openBreaker(url.hostname);
  if (skipped) {
    const replacement = await replaceFailed(options, operation, "unavailable", stored);
    if (replacement.found) return replacement.data;
    const error = new ProviderError(options.provider, "unavailable", `${options.provider} was not asked, because it stopped answering less than a minute ago. Try again in a minute.`);
    recordFailure(error, options.provider, operation);
    throw error;
  }
  for (let attempt = 1; ; attempt += 1) {
    try {
      const data = await fetchOnce(url, options);
      if (!hasError(data)) keepReply(url, body, data, new Date().toISOString());
      // Health counts one outcome per request, after its retries, so retrying does not pause a source sooner.
      recordOutcome(url.hostname, null);
      resetBreaker(url.hostname);
      return data;
    } catch (error) {
      logFailure(error, operation, attempt);
      const limit = error instanceof ProviderError && error.kind === "timeout" ? MAX_ATTEMPTS_AFTER_TIMEOUT : MAX_ATTEMPTS;
      if (!(error instanceof TemporaryError) || attempt >= limit || questionAge() >= RETRY_BUDGET_MS) {
        // "Not found" is a proper answer, so the source is working. A refusal to ask was not an answer from the source.
        if (!isOwnRefusal(error)) recordOutcome(url.hostname, error instanceof ProviderError && error.kind === "not_found" ? null : error instanceof ProviderError ? error.kind : "unavailable");
        const failure = error instanceof ProviderError ? error.kind : "unavailable";
        if (!isOwnRefusal(error) && (failure === "timeout" || failure === "unavailable" || failure === "rate_limited")) tripBreaker(url.hostname, failure);
        if (failure !== "not_found") {
          const replacement = await replaceFailed(options, operation, failure, stored);
          if (replacement.found) return replacement.data;
        }
        recordFailure(error, options.provider, operation);
        throw error;
      }
      await new Promise((resolve) => setTimeout(resolve, retryDelay(attempt, error.waitMs)));
    }
  }
}

/**
 * After a request fails for good, its data may still be had another way. First, live, from the same source by another
 * route, if the caller gave one: the answer then lists the operation as recovered, not failed. Failing that, from a
 * stored copy up to 7 days old: the answer then says the data is stale and when it was fetched. Nothing is made up:
 * if neither works, the failure stands.
 */
async function replaceFailed(
  options: FetchJsonOptions,
  operation: string,
  failure: ProviderErrorKind,
  stored: StoredReply | null,
): Promise<{ found: true; data: unknown } | { found: false }> {
  // The fallback's own failures are held back until it is known whether the data was found some other way.
  let fallbackFailures: SourceFailure[] = [];
  if (options.fallback) {
    const attempt = await holdingFailures(options.fallback.run);
    if (!("error" in attempt)) {
      noteRecovery({ provider: options.provider, operation, failure, recovered_by: options.fallback.name });
      return { found: true, data: attempt.value };
    }
    fallbackFailures = attempt.failures;
  }
  if (stored) {
    noteStale({ provider: options.provider, operation, failure, fetched_at: stored.fetchedAt });
    noteReuse(options.provider, stored.fetchedAt, "stale");
    noteRetrieval(options.provider, stored.fetchedAt);
    return { found: true, data: stored.data };
  }
  // Nothing supplied the data, so the fallback's failures are part of the answer too.
  for (const item of fallbackFailures) noteFailure(item);
  return { found: false };
}

/** "Not found" is a proper answer, so it is not a failure. Anything else is kept for the answer. */
function recordFailure(error: unknown, provider: string, operation: string): void {
  if (error instanceof ProviderError) {
    if (error.kind !== "not_found") noteFailure({ provider: error.provider, operation, failure: error.kind, message: error.message });
    return;
  }
  noteFailure({ provider, operation, failure: "unavailable", message: toSafeMessage(error) });
}

/** Logs the source, operation and type of failure, but never the address, because it can contain the search. */
function logFailure(error: unknown, operation: string, attempt: number): void {
  if (error instanceof ProviderError && error.kind !== "not_found") {
    console.warn(JSON.stringify({ provider: error.provider, operation, attempt, failure: error.kind, message: error.message }));
  }
}

/** An error inside an otherwise successful reply. Such a reply is never stored. */
const hasError = (data: unknown) => typeof data === "object" && data !== null && "error" in data;

/** Wikidata and Wikipedia can say that they are overloaded inside an otherwise successful reply. */
function isBusy(data: unknown): boolean {
  const code = (data as { error?: { code?: unknown } } | null)?.error?.code;
  return typeof code === "string" && /too-busy|maxlag|readonly/.test(code);
}

async function fetchOnce(url: URL, options: FetchJsonOptions): Promise<unknown> {
  if (url.protocol !== "https:" || !sourceForHost(url.hostname)) {
    throw new Error(`Blocked request to unapproved host: ${url.hostname}`);
  }
  const wait = bookTurn(url.hostname, MAX_TURN_WAIT_MS);
  if (wait === null) {
    throw new OwnRefusal(options.provider, "rate_limited", `${options.provider} is being given a short rest after too many requests or errors. Try again in a minute.`);
  }
  if (!useRequest()) {
    throw new OwnRefusal(options.provider, "rate_limited", `${options.provider} was not asked, because this question already needed the most requests allowed. Ask a narrower question.`);
  }
  if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
  const data = await contact(url, options);
  noteLive(options.provider);
  return data;
}

/** MarketMind decided not to ask the source, so the source itself did not fail. */
class OwnRefusal extends ProviderError {}
const isOwnRefusal = (error: unknown) => error instanceof OwnRefusal;

async function contact(url: URL, options: FetchJsonOptions): Promise<unknown> {
  externalStarted();
  try {
    return await ask(url, options);
  } finally {
    externalEnded();
  }
}

async function ask(url: URL, options: FetchJsonOptions): Promise<unknown> {
  const isQuick = QUICK_HOSTS.has(url.hostname);
  const fallbackReady = options.fallback !== undefined;
  const { provider, init, timeoutMs = isQuick ? QUICK_TIMEOUT_MS : fallbackReady ? FALLBACK_TIMEOUT_MS : DEFAULT_TIMEOUT_MS, maxBytes = DEFAULT_MAX_BYTES } = options;

  try {
    const response = await fetch(url, {
      ...init,
      headers: { Accept: "application/json", "User-Agent": userAgentFor(url.hostname),...init?.headers },
      // A redirect could lead to an unapproved host, so redirects are not followed.
      redirect: "manual",
      signal: AbortSignal.timeout(timeoutMs),
    });

    if (!response.ok) {
      await response.body?.cancel();
      if (response.status === 429) {
        const wait = response.headers.get("Retry-After");
        const hint = wait && /^\d+$/.test(wait) ? ` Try again in ${wait} seconds.` : " Try again later.";
        const message = `${provider} is limiting requests.${hint}`;
        if (Number(wait) >= 1 && Number(wait) <= MAX_POLITE_WAIT_S) {
          const brief = new TemporaryError(provider, "rate_limited", message);
          brief.waitMs = (Number(wait) + 0.5) * 1000;
          throw brief;
        }
        throw new ProviderError(provider, "rate_limited", message);
      }
      const Failure = response.status >= 500 ? TemporaryError : ProviderError;
      throw new Failure(
        provider,
        response.status === 404 ? "not_found" : "unavailable",
        `${provider} could not complete the request (HTTP ${response.status}).`,
      );
    }

    const text = await readLimitedText(response.body, maxBytes);
    noteDownload(url.hostname, text.length);
    const data: unknown = JSON.parse(text);
    if (isBusy(data)) throw new TemporaryError(provider, "unavailable", `${provider} is too busy. Try again in a minute.`);
    return data;
  } catch (error) {
    if (error instanceof ProviderError) throw error;
    if (error instanceof BodyTooLargeError) {
      throw new ProviderError(provider, "too_large", `${provider} returned more data than this server accepts.`);
    }
    if (error instanceof SyntaxError) {
      throw new ProviderError(provider, "invalid_response", `${provider} returned a response that could not be read.`);
    }
    if (error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError")) {
      const Failure = isQuick ? TemporaryError : ProviderError;
      throw new Failure(provider, "timeout", `${provider} did not respond in time. Try again later.`);
    }
    throw new TemporaryError(provider, "unavailable", `${provider} could not be reached. Try again later.`);
  }
}
