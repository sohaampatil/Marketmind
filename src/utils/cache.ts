import { noteCache, noteReuse, noteStale, retrievalTime, type StaleUse, staleUses } from "./request-scope";
import { STORE_MAX_AGE_MS } from "./store";
import { timedCache } from "./timing";

/** A copy built from stale stored data is kept only this long: enough for code that keeps data and reads it straight back. */
const STALE_ENTRY_MS = 60_000;

/**
 * A small temporary memory for recent results. Cloudflare may clear it at any
 * time, so it only reduces repeat requests and is never relied on for storage.
 * An expired copy is never returned: it is fetched again, so stale data is not served.
 */
export class TtlCache<T> {
  private readonly entries = new Map<string, { value: T; expiresAt: number; storedAt: number; stale: StaleUse[] }>();

  constructor(
    private readonly ttlMs: number,
    private readonly maxEntries: number,
    /** The provider the data comes from, so an answer can say that it reused that provider's data, and from when. */
    private readonly provider?: string,
  ) {}

  /** How long a copy is kept, for the data-source registry. */
  get maxAgeMs(): number {
    return this.ttlMs;
  }

  get(key: string): T | undefined {
    return timedCache(() => this.lookUp(key));
  }

  private lookUp(key: string): T | undefined {
    const entry = this.entries.get(key);
    // An expired entry is never returned, so old data is not passed off as new.
    if (entry && entry.expiresAt <= Date.now()) this.entries.delete(key);
    const found = entry && entry.expiresAt > Date.now() ? entry : undefined;
    noteCache(found !== undefined);
    if (found && this.provider) {
      // A copy built from stale data stays labelled stale, with the failures that made it necessary.
      for (const use of found.stale) noteStale(use);
      noteReuse(this.provider, new Date(found.storedAt).toISOString(), found.stale.length > 0 ? "stale" : "memory");
    }
    return found?.value;
  }

  set(key: string, value: T): void {
    timedCache(() => this.store(key, value));
  }

  private store(key: string, value: T): void {
    this.entries.delete(key);
    if (this.entries.size >= this.maxEntries) {
      const oldest = this.entries.keys().next().value;
      if (oldest !== undefined) this.entries.delete(oldest);
    }
    const now = Date.now();
    // Data built from a stored copy keeps that copy's fetch time, so it is never dated as newer, and it is never kept
    // past the stored copy's own limit. It must not expire the moment it is kept, though: code that keeps data and reads
    // it straight back, such as the Wikipedia title lookup, would then silently lose it.
    const fetched = this.provider ? retrievalTime(this.provider) : null;
    const storedAt = fetched ? Math.min(now, Date.parse(fetched)) : now;
    const stale = this.provider ? staleUses().filter(({ provider }) => provider === this.provider) : [];
    const isStale = stale.length > 0 || now - storedAt >= STORE_MAX_AGE_MS;
    const expiresAt = isStale ? now + STALE_ENTRY_MS : fetched ? Math.min(now + this.ttlMs, storedAt + STORE_MAX_AGE_MS) : now + this.ttlMs;
    this.entries.set(key, { value, expiresAt, storedAt, stale });
  }

  clear(): void {
    this.entries.clear();
  }
}
