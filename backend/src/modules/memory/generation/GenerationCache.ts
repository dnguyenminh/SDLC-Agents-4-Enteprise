/**
 * GenerationCache — TTL query cache (SA4E-462, TDD §3.3 FR-08, §7.1 TTL 300s).
 * The key is sha256(query + projectId) — raw queries are NEVER logged or
 * stored in plaintext key material beyond the process-local map (TDD §8.3).
 * Hit/miss counters back the `generation_cache_hit_rate` metric (§8.1).
 */
import { createHash } from 'node:crypto';

export interface CacheEntry {
  response: Record<string, unknown>;
  expiresAt: number;
}

export interface CacheStats { hits: number; misses: number; hitRate: number; size: number; }

export class GenerationCache {
  private readonly store = new Map<string, CacheEntry>();
  private hits = 0;
  private misses = 0;

  constructor(
    private readonly ttlSeconds = 300,
    private readonly maxEntries = 200,
  ) {}

  /** sha256(query + projectId) — the §3.3 cache key. */
  static key(query: string, projectId: string): string {
    return createHash('sha256').update(`${projectId}::${query}`).digest('hex');
  }

  /** TTL-aware read — an expired entry is dropped and counted as a miss. */
  get(key: string): Record<string, unknown> | undefined {
    const entry = this.store.get(key);
    if (!entry) {
      this.misses++;
      return undefined;
    }
    if (Date.now() >= entry.expiresAt) {
      this.store.delete(key);
      this.misses++;
      return undefined;
    }
    this.hits++;
    return entry.response;
  }

  /** Insert with TTL + a bounded size (oldest-inserted eviction). */
  set(key: string, response: Record<string, unknown>): void {
    if (this.store.size >= this.maxEntries) {
      const oldest = this.store.keys().next().value;
      if (oldest !== undefined) this.store.delete(oldest);
    }
    this.store.set(key, {
      response,
      expiresAt: Date.now() + this.ttlSeconds * 1000,
    });
  }

  /** The §8.1 cache metrics snapshot. */
  stats(): CacheStats {
    const total = this.hits + this.misses;
    return {
      hits: this.hits,
      misses: this.misses,
      hitRate: total === 0 ? 0 : this.hits / total,
      size: this.store.size,
    };
  }

  /** Test/diagnostic helper — clear all entries. */
  clear(): void {
    this.store.clear();
    this.hits = 0;
    this.misses = 0;
  }
}
