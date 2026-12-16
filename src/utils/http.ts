import { ProviderError } from "./errors";

/** The only websites this server may contact. Users can never supply their own address. */
const ALLOWED_HOSTS = new Set(["www.wikidata.org", "query.wikidata.org", "en.wikipedia.org", "api.worldbank.org"]);

/**
 * Tells each service which app is calling. Wikidata and Wikipedia allow about 10 requests a minute
 * without a contact, and 200 with one, so they are given the project's public page.
 */
function userAgentFor(host: string): string {
  const contact = /\.(wikidata|wikipedia)\.org$/.test(host)
    ? "https://github.com/sohaampatil/Marketmind"
    : "business research prototype";
  return `MarketMind-MCP-bot/0.1 (${contact})`;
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

/** A failure that is often gone a moment later, such as a dropped connection. */
class TemporaryError extends ProviderError {}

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
 * Tries once more after a dropped connection, a server error or a quick lookup that hangs, but never after a rate limit.
 */
export async function fetchJson(url: URL, options: FetchJsonOptions): Promise<unknown> {
  try {
    return await fetchOnce(url, options);
  } catch (error) {
    logFailure(error);
    if (!(error instanceof TemporaryError)) throw error;
  }
  await new Promise((resolve) => setTimeout(resolve, RETRY_DELAY_MS));
  try {
    return await fetchOnce(url, options);
  } catch (error) {
    logFailure(error);
    throw error;
  }
}

/** Logs the source and type of failure, but never the address, because it can contain the search. */
function logFailure(error: unknown): void {
  if (error instanceof ProviderError) {
    console.warn(JSON.stringify({ provider: error.provider, failure: error.kind, message: error.message }));
  }
}

/** Wikidata and Wikipedia can say that they are overloaded inside an otherwise successful reply. */
function isBusy(data: unknown): boolean {
  const code = (data as { error?: { code?: unknown } } | null)?.error?.code;
  return typeof code === "string" && /too-busy|maxlag|readonly/.test(code);
}

async function fetchOnce(url: URL, options: FetchJsonOptions): Promise<unknown> {
  const isQuick = QUICK_HOSTS.has(url.hostname);
  const { provider, init, timeoutMs = isQuick ? QUICK_TIMEOUT_MS : DEFAULT_TIMEOUT_MS, maxBytes = DEFAULT_MAX_BYTES } = options;

  if (url.protocol !== "https:" || !ALLOWED_HOSTS.has(url.hostname)) {
    throw new Error(`Blocked request to unapproved host: ${url.hostname}`);
  }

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
        throw new ProviderError(provider, "rate_limited", `${provider} is limiting requests.${hint}`);
      }
      const Failure = response.status >= 500 ? TemporaryError : ProviderError;
      throw new Failure(
        provider,
        "unavailable",
        `${provider} could not complete the request (HTTP ${response.status}).`,
      );
    }

    const data: unknown = JSON.parse(await readLimitedText(response.body, maxBytes));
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
