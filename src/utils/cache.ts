import { noteCache, noteReuse } from "./request-scope";
import { timedCache } from "./timing";

/**
 * A small temporary memory for recent results. Cloudflare may clear it at any
 * time, so it only reduces repeat requests and is never relied on for storage.
 * An expired copy is never returned: it is fetched again, so stale data is not served.
 */
export class TtlCache<T> {
  private readonly entries = new Map<string, { value: T; expiresAt: number; storedAt: number }>();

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
    if (found && this.provider) noteReuse(this.provider, new Date(found.storedAt).toISOString());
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
    this.entries.set(key, { value, expiresAt: now + this.ttlMs, storedAt: now });
  }

  clear(): void {
    this.entries.clear();
  }
}
