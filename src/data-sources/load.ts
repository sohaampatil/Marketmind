import type { z } from "zod";
import { TtlCache } from "../utils/cache";
import { type FetchJsonOptions, fetchJson } from "../utils/http";
import { parseReply } from "../utils/parse-reply";
import { getSource, type SourceId } from "./registry";

const cache = new TtlCache<unknown>(12 * 60 * 60 * 1000, 300);

export const clearDataCache = (): void => cache.clear();

/** Fetches from a registered source, checks the shape of the reply, and remembers it for 12 hours. */
export async function load<T>(
  id: SourceId,
  schema: z.ZodType<T>,
  url: URL,
  options: Omit<FetchJsonOptions, "provider"> & { cacheKey?: string } = {},
): Promise<T> {
  // A key in the address must not end up in the cache, so a version without it can be given.
  const { cacheKey = url.href, ...rest } = options;
  const key = `${id} ${cacheKey}`;
  const cached = cache.get(key) as T | undefined;
  if (cached !== undefined) return cached;
  const provider = getSource(id).name;
  const data = parseReply(provider, schema, await fetchJson(url, { provider, ...rest }));
  cache.set(key, data);
  return data;
}
