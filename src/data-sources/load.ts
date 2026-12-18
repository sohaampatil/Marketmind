import type { z } from "zod";
import { TtlCache } from "../utils/cache";
import { type FetchJsonOptions, fetchJson } from "../utils/http";
import { parseReply } from "../utils/parse-reply";
import { noteRetrieval, noteReuse } from "../utils/request-scope";
import { getSource, type SourceId } from "./registry";

const HOUR = 60 * 60 * 1000;
/** Official statistics and filings change a few times a year at most. News changes all the time. */
const cache = new TtlCache<{ data: unknown; at: string }>(12 * HOUR, 300);
const newsCache = new TtlCache<{ data: unknown; at: string }>(HOUR / 4, 50);
const TIME_SENSITIVE: ReadonlySet<SourceId> = new Set(["gdelt"]);

export const clearDataCache = (): void => {
  cache.clear();
  newsCache.clear();
};

/**
 * Fetches from a registered source, checks the shape of the reply, and remembers it for 12 hours, or 15 minutes for news.
 * The time it was really fetched is kept with it, so that a remembered copy is dated correctly.
 */
export async function load<T>(
  id: SourceId,
  schema: z.ZodType<T>,
  url: URL,
  options: Omit<FetchJsonOptions, "provider"> & { cacheKey?: string } = {},
): Promise<T> {
  // A key in the address must not end up in the cache, so a version without it can be given.
  const { cacheKey = url.href, ...rest } = options;
  const key = `${id} ${cacheKey}`;
  const store = TIME_SENSITIVE.has(id) ? newsCache : cache;
  const cached = store.get(key);
  if (cached !== undefined) {
    noteRetrieval(id, cached.at);
    noteReuse(getSource(id).name, cached.at);
    return cached.data as T;
  }
  const provider = getSource(id).name;
  const data = parseReply(provider, schema, await fetchJson(url, { provider, ...rest }), rest.operation);
  const at = new Date().toISOString();
  store.set(key, { data, at });
  noteRetrieval(id, at);
  return data;
}
