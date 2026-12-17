/**
 * SA4E-454 dot 8.7.7 — the WORKER-SIDE 429 wait/retry.
 *
 * Live evidence (session `01a2843d`, nemotron-3-ultra-550b): 8 workers spawned
 * at once on a cloud model → `429 Too Many Requests` → every worker DIED
 * instantly (PEER_003/UNKNOWN). A worker must WAIT and retry with a jittered
 * backoff instead of dying; after the retries it surfaces RATE_LIMITED.
 */
import { describe, it, expect, vi } from 'vitest';

vi.mock('../dispatch-turn-execute.js', () => ({ runTurnWithWatchdog: vi.fn() }));

import { runTurnWithWatchdog } from '../dispatch-turn-execute.js';
import {
  runTurnWith429Retry, peer429DelayMs, parseRetryAfterSec,
  PEER_429_BASE_DELAY_MS, PEER_429_MAX_DELAY_MS, RETRY_AFTER_MAX_PEER,
} from '../peer-429-retry.js';
import type { TurnContext } from '../dispatch-turn-types.js';

/** The minimal turn context the retry loop touches (peer + thinking). */
const ctx = {
  peer: { tabId: 'tab-w' },
  thinking: { push: () => {}, flush: () => {} },
} as unknown as TurnContext;

/** Fast seams — no real timers, no real backoff (the delay math is unit-tested). */
const fast = { delayMs: () => 1, sleep: async () => {} };
const E429 = 'HTTP 429 {"status":429,"title":"Too Many Requests"}';

describe('peer429DelayMs — Retry-After, exponential backoff + jitter, cap', () => {
  it('honours Retry-After (seconds) when present', () => {
    expect(peer429DelayMs('HTTP 429 Retry-After: 7', 0)).toBe(7000);
    expect(peer429DelayMs('rate limited "retry_after": 3', 1)).toBe(3000);
  });

  it('caps a huge Retry-After at the peer bound (dot 8.7.11)', () => {
    expect(peer429DelayMs('Retry-After: 99999', 0)).toBe(RETRY_AFTER_MAX_PEER);
  });

  it('exponential backoff + jitter stays in [base*2^n, base*2^n+base] and is capped', () => {
    for (let attempt = 0; attempt < 4; attempt++) {
      const d = peer429DelayMs(E429, attempt);
      const base = PEER_429_BASE_DELAY_MS * Math.pow(2, attempt);
      expect(d).toBeGreaterThanOrEqual(Math.min(base, PEER_429_MAX_DELAY_MS));
      expect(d).toBeLessThanOrEqual(Math.min(base + PEER_429_BASE_DELAY_MS, PEER_429_MAX_DELAY_MS));
    }
    expect(peer429DelayMs(E429, 10)).toBe(PEER_429_MAX_DELAY_MS);
  });
});

describe('parseRetryAfterSec', () => {
  it('reads the header and the JSON field, else undefined', () => {
    expect(parseRetryAfterSec('Retry-After: 12')).toBe(12);
    expect(parseRetryAfterSec('{"retry_after": 5}')).toBe(5);
    expect(parseRetryAfterSec('HTTP 429 Too Many Requests')).toBeUndefined();
  });
});

describe('runTurnWith429Retry — wait + retry instead of dying', () => {
  /**
   * A controllable turn: `throws[i]` is the error of call i (null = succeed);
   * once the list is exhausted the LAST entry repeats when `repeatLast`.
   */
  const turnThrowing = (throws: Array<string | null>, repeatLast = false) => {
    let calls = 0;
    vi.mocked(runTurnWithWatchdog).mockImplementation(async () => {
      const i = calls;
      calls += 1;
      const msg = i < throws.length ? throws[i]! : (repeatLast ? throws[throws.length - 1]! : null);
      if (msg) throw new Error(msg);
      return { text: 'done' } as never;
    });
    return () => calls;
  };

  it('retries a 429 and returns when a later attempt succeeds', async () => {
    const count = turnThrowing([E429, E429, null]);
    const result = await runTurnWith429Retry(ctx, { ...fast, maxRetries: 3 });
    expect(result).toEqual({ text: 'done' });
    expect(count()).toBe(3);
  });

  it('tags RATE_LIMITED after the retries are exhausted', async () => {
    const count = turnThrowing([E429], true);
    await expect(runTurnWith429Retry(ctx, { ...fast, maxRetries: 2 })).rejects.toThrow(/RATE_LIMITED/);
    expect(count()).toBe(3); // attempt 0, 1, 2
  });

  it('re-throws a non-429 error unchanged after a single attempt', async () => {
    const count = turnThrowing(['boom — the tool crashed'], true);
    await expect(runTurnWith429Retry(ctx, fast)).rejects.toThrow('boom — the tool crashed');
    expect(count()).toBe(1);
  });
});