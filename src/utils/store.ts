import { AsyncLocalStorage } from "node:async_hooks";

/**
 * Keeps Wikidata replies in Cloudflare's KV storage, so that a busy or failing Wikidata does not change an answer, and
 * Wikidata is asked less often. A copy is used freely for 24 hours. From 24 hours to 7 days it is used only if
 * Wikidata fails, and the answer is then marked STALE with the time the copy was fetched. Each copy keeps that time,
 * so an answer can say how old the data is. Only public replies from approved Wikidata hosts are kept; keys are hashes
 * of the request. Without a KV binding (local tests) nothing is stored and every request goes to the source.
 * It also keeps small records of MarketMind's own, such as the last competitor list for a question (readValue, keepValue).
 */

/** Hosts whose replies are kept. */
export const STORED_HOSTS = new Set(["query.wikidata.org", "www.wikidata.org"]);
/** How long a copy may be used in place of asking Wikidata. */
export const STORE_MAX_AGE_MS = 24 * 60 * 60 * 1000;
/**
 * How long a copy is kept. After 24 hours it is used only if Wikidata fails, and the answer then says that it is stale
 * and when it was fetched. KV deletes it after this.
 */
export const STALE_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;
/** Larger replies are not kept. KV allows far more, but large replies are rare and need not be kept. */
const MAX_STORED_CHARS = 1_000_000;

/** The parts of Cloudflare's KV binding that are used, so tests can pass a simple stand-in. */
export interface KeyValueStore {
  get(key: string): Promise<string | null>;
  put(key: string, value: string, options?: { expirationTtl?: number }): Promise<void>;
}

interface StoreContext {
  kv: KeyValueStore;
  /** Lets a write finish after the reply is sent. */
  waitUntil: (work: Promise<unknown>) => void;
}

const storage = new AsyncLocalStorage<StoreContext>();

/** Makes the store available to everything that runs for one web request. */
export const withStore = <T>(context: StoreContext | null, work: () => T): T =>
  context ? storage.run(context, work) : work();

export interface StoredReply {
  fetchedAt: string;
  data: unknown;
  /** True if younger than 24 hours. An older copy may be used only when Wikidata fails. */
  fresh: boolean;
}

async function keyFor(url: URL, body: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`${url.href}\n${body}`));
  return `wikidata:${[...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("")}`;
}

const isStored = (url: URL) => STORED_HOSTS.has(url.hostname) && storage.getStore() !== undefined;

/** A copy younger than 7 days, marked fresh if younger than 24 hours, or null. A store that cannot be read is treated as empty. */
export async function readStored(url: URL, body: string, now = Date.now()): Promise<StoredReply | null> {
  const context = storage.getStore();
  if (!context || !isStored(url)) return null;
  try {
    const text = await context.kv.get(await keyFor(url, body));
    if (!text) return null;
    const stored = JSON.parse(text) as Partial<StoredReply>;
    const fetched = typeof stored.fetchedAt === "string" ? Date.parse(stored.fetchedAt) : NaN;
    // KV may keep a copy a little past its expiry, so the age is checked here too.
    if (!Number.isFinite(fetched) || now - fetched >= STALE_MAX_AGE_MS || fetched > now + 60_000 || !("data" in stored)) return null;
    return { fetchedAt: stored.fetchedAt!, data: stored.data, fresh: now - fetched < STORE_MAX_AGE_MS };
  } catch {
    console.warn(JSON.stringify({ store: "read_failed" }));
    return null;
  }
}

/** Keeps a reply. A failed write, such as one past the free plan's daily limit, only means the next request asks Wikidata. */
export function keepReply(url: URL, body: string, data: unknown, fetchedAt: string): void {
  const context = storage.getStore();
  if (!context || !isStored(url)) return;
  const text = JSON.stringify({ fetchedAt, data });
  if (text.length > MAX_STORED_CHARS) return;
  const write = keyFor(url, body)
    .then((key) => context.kv.put(key, text, { expirationTtl: STALE_MAX_AGE_MS / 1000 }))
    .catch(() => console.warn(JSON.stringify({ store: "write_failed" })));
  context.waitUntil(write);
}

/**
 * Reads a small record that MarketMind keeps itself, such as the last list given for a question. These are never
 * presented as source data. Null without storage, or if the store cannot be read.
 */
export async function readValue<T>(key: string): Promise<T | null> {
  const context = storage.getStore();
  if (!context) return null;
  try {
    const text = await context.kv.get(key);
    return text ? (JSON.parse(text) as T) : null;
  } catch {
    console.warn(JSON.stringify({ store: "read_failed" }));
    return null;
  }
}

/** Keeps a small record of MarketMind's own for a while. A failed write only loses the record. */
export function keepValue(key: string, value: unknown, ttlSeconds: number): void {
  const context = storage.getStore();
  if (!context) return;
  const text = JSON.stringify(value);
  if (text.length > MAX_STORED_CHARS) return;
  context.waitUntil(context.kv.put(key, text, { expirationTtl: ttlSeconds }).catch(() => console.warn(JSON.stringify({ store: "write_failed" }))));
}
