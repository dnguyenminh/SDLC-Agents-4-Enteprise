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
