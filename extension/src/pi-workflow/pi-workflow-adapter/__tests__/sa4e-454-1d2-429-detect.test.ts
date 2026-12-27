/**
 * SA4E-454 Đợt 1 — 1D-2 429 detection primitives (adapter-session-429.ts):
 * classifier, Retry-After parsing, the 10s cooldown (dot 8.7.11), the fallback index,
 * the abortable wait, and the hard source guarantees (no global config write,
 * ≤200 lines/file).
 */
import { describe, it, expect, afterEach } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import {
  COOLDOWN_429_MS, MAX_429_RETRIES,
  clear429State, firstFallbackIndex, isDegradedFunctionError, isRateLimitError,
  isRetryableProviderError, parseRetryAfter, record429Hit, waitWithAbort,
} from '../adapter-session-429.js';

afterEach(() => { });

describe('SA4E-454 1D-2 — 429 detection + Retry-After', () => {
  it('detects 429 / rate-limit messages only', () => {
    expect(isRateLimitError('HTTP 429 Too Many Requests')).toBe(true);
    expect(isRateLimitError('rate limit exceeded')).toBe(true);
    expect(isRateLimitError('rate_limit')).toBe(true);
    expect(isRateLimitError('HTTP 400 exceed_context_size_error')).toBe(false);
    expect(isRateLimitError('HTTP 500 Internal Server Error')).toBe(false);
  });

  it('recognises the NVIDIA NIM DEGRADED-function overload as retryable (not a fatal 400)', () => {
    const degraded = 'HTTP 400 {"detail":"Function id ntr: DEGRADED function cannot be invoked"}';
    expect(isDegradedFunctionError(degraded)).toBe(true);
    expect(isRateLimitError(degraded)).toBe(false); // NOT a rate limit …
    expect(isRetryableProviderError(degraded)).toBe(true); // … but retryable (cooldown + retry)
    expect(isRetryableProviderError('HTTP 429 Too Many Requests')).toBe(true);
    expect(isRetryableProviderError('HTTP 500 Internal Server Error')).toBe(false);
  });

  it('parses Retry-After (header + json) and ignores the rest', () => {
    expect(parseRetryAfter('HTTP 429 ... Retry-After: 45')).toBe(45);
    expect(parseRetryAfter('{"retry_after": 12}')).toBe(12);
    expect(parseRetryAfter('HTTP 429 plain')).toBeUndefined();
  });

  it('record429Hit backoff GROWS exponentially (Equal Jitter, 180s cap) — not a flat 10s', () => {
    const tabId = 'tab-cooldown';
    clear429State(tabId);
    const delays: number[] = [];
    for (let i = 0; i < 12; i++) delays.push(record429Hit(tabId, 'HTTP 429 Too Many Requests').delayMs);
    clear429State(tabId);
    // attempt 1: base 2s → Equal Jitter [1s, 2s]. attempt 10: capped 180s → [90s, 180s].
    expect(delays[0]).toBeGreaterThanOrEqual(1000);
    expect(delays[0]).toBeLessThanOrEqual(2000);
    expect(delays[9]).toBeGreaterThanOrEqual(90000);
    expect(delays[9]).toBeLessThanOrEqual(180000);
    expect(delays[11]).toBeLessThanOrEqual(180000); // never above the 180s cap
    expect(delays[0]).toBeLessThan(COOLDOWN_429_MS); // no longer the flat 10s
    expect(MAX_429_RETRIES).toBe(10);
  });

  it('firstFallbackIndex starts after the current model when listed', () => {
    expect(firstFallbackIndex(['main-model', 'fb-a'], 'main-model')).toBe(1);
    expect(firstFallbackIndex(['fb-a'], 'other')).toBe(0);
  });
});

describe('SA4E-454 1D-2 — waitWithAbort (the REAL abort signal)', () => {
  it('resolves after ms when no signal is given', async () => {
    await expect(waitWithAbort(5)).resolves.toBeUndefined();
  });

  it('rejects immediately on an already-aborted signal', async () => {
    const c = new AbortController();
    c.abort();
    await expect(waitWithAbort(5000, c.signal)).rejects.toThrow('Aborted');
  });

  it('rejects mid-wait when the signal fires (user Stop)', async () => {
    const c = new AbortController();
    const p = waitWithAbort(60000, c.signal);
    setTimeout(() => c.abort(), 5);
    await expect(p).rejects.toThrow('Aborted');
  });
});

describe('SA4E-454 1D-2 — hard source guarantees', () => {
  const DIR = path.resolve(__dirname, '..');
  const files = ['adapter-session-429.ts', 'adapter-session-turn-errors.ts'];

  it('neither file writes the global VS Code configuration', () => {
    for (const f of files) {
      const src = fs.readFileSync(path.join(DIR, f), 'utf8');
      expect(src).not.toContain('getConfiguration');
      expect(src).not.toContain('ConfigurationTarget');
      expect(src).not.toMatch(/\.update\(\s*['"]llm\.model/);
    }
  });

  it('both files stay inside the 200-line standard', () => {
    for (const f of files) {
      const lines = fs.readFileSync(path.join(DIR, f), 'utf8').split('\n').length;
      expect(lines, `${f} is ${lines} lines`).toBeLessThanOrEqual(200);
    }
  });
});

