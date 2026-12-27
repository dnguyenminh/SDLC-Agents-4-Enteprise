/**
 * SA4E-468 — the canonical backoff curve (TDD §7.2, §12.4).
 *
 * Traces: TDD §7.2.1 (5 s → 15 min, exponential), TDD §7.2.2 (±20 % jitter),
 * TDD §12.4 (the curve is the single source of truth — the schedule lives on
 * the row, the worker never sleeps).
 */
import { describe, it, expect } from 'vitest';
import {
  BACKOFF_BASE_MS,
  BACKOFF_JITTER_RATIO,
  BACKOFF_MAX_MS,
  BACKOFF_MIN_MS,
  RATE_LIMIT_BACKOFF_FLOOR_MS,
  computeBackoff,
  computeBackoffMs,
  computeNextAttemptAt,
} from '../backoff.js';

/** A deterministic jitter source — `random` = 0.5 ⇒ no jitter at all. */
const NO_JITTER = () => 0.5;

describe('computeBackoffMs — the exponential curve', () => {
  it('starts at the 5-second base delay', () => {
    expect(computeBackoffMs(0, { random: NO_JITTER })).toBe(BACKOFF_BASE_MS);
  });

  it('doubles the delay on every retry', () => {
    const delays = [0, 1, 2, 3, 4].map((n) => computeBackoffMs(n, { random: NO_JITTER }));
    expect(delays).toEqual([5_000, 10_000, 20_000, 40_000, 80_000]);
  });

  it('clamps the curve at the 15-minute ceiling', () => {
    expect(computeBackoffMs(20, { random: NO_JITTER })).toBe(BACKOFF_MAX_MS);
    expect(computeBackoffMs(100, { random: NO_JITTER })).toBe(BACKOFF_MAX_MS);
  });

  it('never returns less than the floor', () => {
    // A base below the floor is lifted to it (the floor wins).
    expect(computeBackoffMs(0, { baseMs: 10, random: NO_JITTER })).toBe(BACKOFF_MIN_MS);
  });

  it('treats a non-numeric retry count as the first retry', () => {
    expect(computeBackoffMs(Number.NaN, { random: NO_JITTER })).toBe(BACKOFF_BASE_MS);
  });
});

describe('computeBackoffMs — the ±20 % jitter', () => {
  it('applies the LOW end of the band (random = 0)', () => {
    const value = computeBackoffMs(0, { random: () => 0 });
    expect(value).toBe(Math.round(BACKOFF_BASE_MS * (1 - BACKOFF_JITTER_RATIO)));
    expect(value).toBe(4_000);
  });

  it('applies the HIGH end of the band (random = 1)', () => {
    const value = computeBackoffMs(0, { random: () => 1 });
    expect(value).toBe(Math.round(BACKOFF_BASE_MS * (1 + BACKOFF_JITTER_RATIO)));
    expect(value).toBe(6_000);
  });

  it('keeps every value inside the ±20 % band around the raw delay', () => {
    for (const retry of [0, 1, 2, 3]) {
      const raw = Math.min(BACKOFF_BASE_MS * 2 ** retry, BACKOFF_MAX_MS);
      for (const r of [0, 0.25, 0.5, 0.75, 1]) {
        const value = computeBackoffMs(retry, { random: () => r });
        expect(value).toBeGreaterThanOrEqual(Math.floor(raw * (1 - BACKOFF_JITTER_RATIO)));
        expect(value).toBeLessThanOrEqual(Math.min(Math.ceil(raw * (1 + BACKOFF_JITTER_RATIO)), BACKOFF_MAX_MS));
      }
    }
  });

  it('NEVER exceeds the 15-minute ceiling — the jitter is clamped too', () => {
    // The TDD §7.2.2 reference snippet can reach 1.2 * max; the SM charter
    // requires the ceiling to hold.
    for (const r of [0, 0.5, 1]) {
      expect(computeBackoffMs(20, { random: () => r })).toBeLessThanOrEqual(BACKOFF_MAX_MS);
    }
  });
});

describe('computeBackoff — the decision object', () => {
  it('reports the raw delay, the jitter and the absolute timestamp', () => {
    const now = new Date('2026-12-17T00:00:00.000Z');
    const decision = computeBackoff(2, { random: NO_JITTER }, now);
    expect(decision.rawMs).toBe(20_000);
    expect(decision.delayMs).toBe(20_000);
    expect(decision.jitterMs).toBe(0);
    expect(decision.nextAttemptAt).toBe('2026-12-17T00:00:20.000Z');
  });

  it('produces an ISO timestamp for the next attempt', () => {
    const now = new Date('2026-12-17T00:00:00.000Z');
    const at = computeNextAttemptAt(0, { random: NO_JITTER }, now);
    expect(at).toBe('2026-12-17T00:00:05.000Z');
    expect(new Date(at).toISOString()).toBe(at);
  });
});

describe('the rate-limit floor', () => {
  it('is 30 seconds — longer than the default curve', () => {
    expect(RATE_LIMIT_BACKOFF_FLOOR_MS).toBe(30_000);
    expect(RATE_LIMIT_BACKOFF_FLOOR_MS).toBeGreaterThan(BACKOFF_BASE_MS);
  });
});
