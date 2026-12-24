/**
 * RateLimiter — in-memory token bucket per key (SA4E-463, AC4.9). Reused by
 * `mem_search` and `/generate`. The key set is bounded so a flood of distinct
 * keys cannot grow the map without limit.
 */
import type { RateLimitDecision } from './models/AntiHack.js';

/** The bucket parameters. */
export interface RateLimitConfig {
  /** Burst size (tokens). */
  capacity: number;
  /** Refill rate in tokens per second. */
  refillPerSecond: number;
}

/** The most buckets kept at once — the oldest is evicted beyond this. */
const MAX_TRACKED_KEYS = 10_000;

interface Bucket { tokens: number; updatedAt: number }

export class RateLimiter {
  private readonly buckets = new Map<string, Bucket>();

  constructor(
    private readonly config: RateLimitConfig,
    private readonly now: () => number = Date.now,
  ) {}

  /** Take one token for `key`; `allowed` is false when the bucket is empty. */
  consume(key: string): RateLimitDecision {
    const bucket = this.refill(key);
    if (bucket.tokens >= 1) {
      bucket.tokens -= 1;
      return { allowed: true, retryAfterMs: 0, remaining: Math.floor(bucket.tokens) };
    }
    const missing = 1 - bucket.tokens;
    const retryAfterMs = Math.ceil((missing / this.config.refillPerSecond) * 1000);
    return { allowed: false, retryAfterMs, remaining: 0 };
  }

  /** Bring the bucket of `key` up to date (creating it full when new). */
  private refill(key: string): Bucket {
    const at = this.now();
    const bucket = this.buckets.get(key) ?? { tokens: this.config.capacity, updatedAt: at };
    const gained = ((at - bucket.updatedAt) / 1000) * this.config.refillPerSecond;
    bucket.tokens = Math.min(this.config.capacity, bucket.tokens + gained);
    bucket.updatedAt = at;
    this.buckets.delete(key);
    this.buckets.set(key, bucket); // re-insert: Map order = recency
    if (this.buckets.size > MAX_TRACKED_KEYS) {
      const oldest = this.buckets.keys().next().value as string;
      this.buckets.delete(oldest);
    }
    return bucket;
  }
}

/** 60 burst, 1/s sustained (= 60 requests per minute per project+actor). */
export const SEARCH_RATE_LIMIT: RateLimitConfig = { capacity: 60, refillPerSecond: 1 };
/** Generation is expensive (LLM): 10 burst, one every 6 s sustained. */
export const GENERATE_RATE_LIMIT: RateLimitConfig = { capacity: 10, refillPerSecond: 1 / 6 };
