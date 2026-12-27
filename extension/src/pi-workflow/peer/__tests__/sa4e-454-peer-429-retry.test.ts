/**
 * SA4E-454 dot 8.7.7 — the worker-side 429 WAIT+RETRY policy (the pure math).
 *
 * Live evidence (session `01a2843d`, nemotron-3-ultra-550b): 8 workers spawned
 * at once on a cloud model → `429 Too Many Requests` → every worker DIED
 * instantly (PEER_003/UNKNOWN). The policy: wait + retry with a jittered
 * backoff; Retry-After wins; the allowance ≈ OpenCode's (dot 8.7.11).
 *
 * dot 8.7.14: the whole-turn retry loop (`runTurnWith429Retry`) was REPLACED
 * by the LLM-CALL-level retry inside the peer session executor — the turn
 * CONTINUES after a recovered call instead of re-running from the start.
 * Those behaviours live in `sa4e-454-dot814-llm-call-retry.test.ts`.
 */
import { describe, it, expect } from 'vitest';
import {
  peer429DelayMs, parseRetryAfterSec,
  PEER_429_BASE_DELAY_MS, PEER_429_MAX_DELAY_MS, RETRY_AFTER_MAX_PEER,
} from '../peer-transient-policy.js';

const E429 = 'HTTP 429 {"status":429,"title":"Too Many Requests"}';

describe('the 429 ceiling — the project 3-minute budget (single source of truth)', () => {
  it('PEER_429_MAX_DELAY_MS and RETRY_AFTER_MAX_PEER are both 180s', () => {
    // SA4E-454: the old 10s OpenCode cap clipped the exponential curve; the cap
    // is now RATE_LIMIT_BACKOFF_MAX_MS (delegation-budgeted-rounds.ts) = 3 min.
    expect(PEER_429_MAX_DELAY_MS).toBe(180_000);
    expect(RETRY_AFTER_MAX_PEER).toBe(180_000);
  });
});

describe('peer429DelayMs — Retry-After, exponential backoff + Equal Jitter', () => {
  it('honours Retry-After (seconds) when present', () => {
    expect(peer429DelayMs('HTTP 429 Retry-After: 7', 0)).toBe(7000);
    expect(peer429DelayMs('rate limited "retry_after": 3', 1)).toBe(3000);
  });

  it('caps a huge Retry-After at the peer bound', () => {
    expect(peer429DelayMs('Retry-After: 99999', 0)).toBe(RETRY_AFTER_MAX_PEER);
  });

  it('Equal Jitter keeps [half, cap] for every attempt — jitter SURVIVES the 180s cap', () => {
    // The old min(exp+jitter, cap) crushed the jitter to 0 at the ceiling (a
    // fan-out retried in lockstep). Equal Jitter over [half, cap] keeps each
    // worker on a different phase even when capped at 180s.
    for (let attempt = 0; attempt <= 10; attempt++) {
      const capped = Math.min(PEER_429_BASE_DELAY_MS * Math.pow(2, attempt), PEER_429_MAX_DELAY_MS);
      const half = Math.floor(capped / 2);
      const d = peer429DelayMs(E429, attempt);
      expect(d).toBeGreaterThanOrEqual(half);
      expect(d).toBeLessThanOrEqual(capped);
    }
    // At the cap the delay is jittered over [90s, 180s], NOT pinned to 180s.
    const cappedAtCeiling = peer429DelayMs(E429, 10);
    expect(cappedAtCeiling).toBeGreaterThanOrEqual(90_000);
    expect(cappedAtCeiling).toBeLessThanOrEqual(180_000);
  });
});

describe('parseRetryAfterSec', () => {
  it('reads the header and the JSON field, else undefined', () => {
    expect(parseRetryAfterSec('Retry-After: 12')).toBe(12);
    expect(parseRetryAfterSec('{"retry_after": 5}')).toBe(5);
    expect(parseRetryAfterSec('HTTP 429 Too Many Requests')).toBeUndefined();
  });
});
