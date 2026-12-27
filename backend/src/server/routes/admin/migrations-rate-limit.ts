/**
 * SA4E-479 FEAT-003 — rate limit of the mutating routes (TDD 4 check 4, NFR-04):
 * an in-memory sliding window of 30 requests per minute per user. No limiter existed in the
 * admin routes (verified before coding, TDD R4), so the console owns this one; state is
 * per route instance and never persisted.
 */
import { NO_STORE_HEADERS } from './migrations-errors.js';

/** Maximum mutating requests per window (NFR-04). */
export const RATE_LIMIT_MAX = 30;
/** Sliding window length in ms (one minute). */
export const RATE_WINDOW_MS = 60_000;

/** Sliding-window counter of one key (user id). */
class WindowCounter {
  private hits: number[] = [];

  /** Record one hit; @returns true when the request is allowed. */
  allow(now: number): boolean {
    this.prune(now);
    if (this.hits.length >= RATE_LIMIT_MAX) return false;
    this.hits.push(now);
    return true;
  }

  /** Seconds until the oldest hit leaves the window (for Retry-After). */
  retryAfterSec(now: number): number {
    this.prune(now);
    const oldest = this.hits[0];
    return oldest === undefined ? 0 : Math.max(1, Math.ceil((oldest + RATE_WINDOW_MS - now) / 1000));
  }

  /** Drop hits that left the window. */
  private prune(now: number): void {
    this.hits = this.hits.filter((t) => now - t < RATE_WINDOW_MS);
  }
}

/** Per-user sliding-window limiter of the mutating routes. */
export class MigrationRateLimiter {
  private readonly windows = new Map<string, WindowCounter>();

  /** @param now injectable clock (tests) */
  constructor(private readonly now: () => number = Date.now) {}

  /** Is one more mutating request allowed for this user? */
  allow(userId: string): boolean {
    return this.window(userId).allow(this.now());
  }

  /** The 429 RATE_LIMITED response with a Retry-After hint. */
  refusal(userId: string): Response {
    const retryAfter = this.window(userId).retryAfterSec(this.now());
    return new Response(
      JSON.stringify({ error: 'RATE_LIMITED', message: 'too many migration requests; wait a minute', details: {} }),
      { status: 429, headers: { 'Content-Type': 'application/json', 'Retry-After': String(retryAfter), ...NO_STORE_HEADERS } },
    );
  }

  /** The counter of one user (created on first use). */
  private window(userId: string): WindowCounter {
    let w = this.windows.get(userId);
    if (!w) {
      w = new WindowCounter();
      this.windows.set(userId, w);
    }
    return w;
  }
}