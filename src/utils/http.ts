import { bookTurn, recordOutcome } from "../data-sources/health";
import { readSetting, sourceForHost } from "../data-sources/registry";
import { ProviderError } from "./errors";
import { noteDownload, shareRunning, useRequest } from "./request-scope";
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
const RETRY_DELAY_MS = 500;
/** How long to wait for a turn with a source that limits how often it can be asked. */
const MAX_TURN_WAIT_MS = 8_000;

/** A failure that is often gone a moment later, such as a dropped connection. */
class TemporaryError extends ProviderError {
  waitMs = RETRY_DELAY_MS;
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
  init?: { method?: string; headers?: Record<string, string>; body?: string };
  timeoutMs?: number;
  maxBytes?: number;
}

/**
 * Fetches JSON from an approved source, with a time limit, a size limit and clear errors.
 * Tries once more after a dropped connection, a server error or a quick lookup that hangs, but after a rate limit only if
 * the source itself says that it will be ready within three seconds.
 */
export function fetchJson(url: URL, options: FetchJsonOptions): Promise<unknown> {
  // Two parts of one answer often need the same thing at the same time, so they share one request.
  return shareRunning(`${url.href} ${options.init?.body ?? ""}`, () => fetchWithRetry(url, options));
}

async function fetchWithRetry(url: URL, options: FetchJsonOptions): Promise<unknown> {
  let waitMs: number;
  try {
    return await fetchOnce(url, options);
  } catch (error) {
    logFailure(error);
    if (!(error instanceof TemporaryError)) throw error;
    waitMs = error.waitMs;
  }
  await new Promise((resolve) => setTimeout(resolve, waitMs));
  try {
    return await fetchOnce(url, options);
  } catch (error) {
    logFailure(error);
    throw error;
  }
}

/** Logs the source and type of failure, but never the address, because it can contain the search. */
function logFailure(error: unknown): void {
  if (error instanceof ProviderError && error.kind !== "not_found") {
    console.warn(JSON.stringify({ provider: error.provider, failure: error.kind, message: error.message }));
  }
}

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
    throw new ProviderError(options.provider, "rate_limited", `${options.provider} is being given a short rest after too many requests or errors. Try again in a minute.`);
  }
  if (!useRequest()) {
    throw new ProviderError(options.provider, "rate_limited", `${options.provider} was not asked, because this question already needed the most requests allowed. Ask a narrower question.`);
  }
  if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
  try {
    const data = await contact(url, options);
    recordOutcome(url.hostname, null);
    return data;
  } catch (error) {
    // "Not found" is a proper answer, so the source is working.
    const kind = error instanceof ProviderError ? error.kind : "unavailable";
    recordOutcome(url.hostname, kind === "not_found" ? null : kind);
    throw error;
  }
}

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
  const { provider, init, timeoutMs = isQuick ? QUICK_TIMEOUT_MS : DEFAULT_TIMEOUT_MS, maxBytes = DEFAULT_MAX_BYTES } = options;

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
