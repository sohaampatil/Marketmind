import { noteCache } from "./request-scope";
import { timedCache } from "./timing";

/**
 * A small temporary memory for recent results. Cloudflare may clear it at any
 * time, so it only reduces repeat requests and is never relied on for storage.
 */
export class TtlCache<T> {
  private readonly entries = new Map<string, { value: T; expiresAt: number }>();

  constructor(
    private readonly ttlMs: number,
    private readonly maxEntries: number,
  ) {}

  get(key: string): T | undefined {
    return timedCache(() => this.lookUp(key));
  }

  private lookUp(key: string): T | undefined {
    const entry = this.entries.get(key);
    // An expired entry is never returned, so old data is not passed off as new.
    if (entry && entry.expiresAt <= Date.now()) this.entries.delete(key);
    const found = entry && entry.expiresAt > Date.now() ? entry.value : undefined;
    noteCache(found !== undefined);
    return found;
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
    this.entries.set(key, { value, expiresAt: Date.now() + this.ttlMs });
  }

  clear(): void {
    this.entries.clear();
  }
}
