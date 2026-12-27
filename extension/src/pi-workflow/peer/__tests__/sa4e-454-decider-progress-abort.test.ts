/**
 * SA4E-454 — the StrategyDecider's retry is now VISIBLE + CANCELABLE.
 *
 * Live evidence (tab `84d8ef4a`, 07:01→07:11): the decider retried a DEGRADED
 * 400 ten times (1.3s → 148s, ~10 min) with ONLY a silent debugLog — no
 * `chat:workingStatus` (no Working bar / Stop button) and no AbortSignal (a
 * user Stop could not interrupt it). These tests pin the two new controls:
 *  1. `onProgress` fires for every transient retry (count + wait), and
 *  2. an `AbortSignal` escapes a long backoff promptly (no 148s hang).
 * Split from sa4e-454-dot89 (which pins the retry COUNT); strategy-decider.test.ts
 * is already >200 lines (size debt), so a fresh file keeps this one clean.
 */
import { describe, it, expect, vi } from 'vitest';
import { decideStrategy } from '../strategy-decider.js';
import type { LlmProvider } from '../../../mcp/llm-provider';

const DECISION =
  '{"strategy":"delegate","reason":"broad review","scopes":["backend/src"],' +
  '"mode":"blocking","roles":["sa-agent","dev-agent"]}';

const provider = (chat: ReturnType<typeof vi.fn>): LlmProvider =>
  ({ isAvailable: async () => true, getContextWindow: () => 128000, chat } as unknown as LlmProvider);

const E429 = 'HTTP 429 Too Many Requests';

describe('SA4E-454 — the decider reports each transient retry via onProgress', () => {
  it('fires onProgress with the retry number + wait for every transient error', async () => {
    const chat = vi.fn()
      .mockRejectedValueOnce(new Error(E429))
      .mockRejectedValueOnce(new Error(E429))
      .mockResolvedValueOnce(DECISION);
    const onProgress = vi.fn();
    vi.useFakeTimers();
    try {
      const pending = decideStrategy(provider(chat), 'review project', 'backend/src', { onProgress });
      await vi.advanceTimersByTimeAsync(2_000_000);
      expect((await pending).strategy).toBe('delegate');
    } finally { vi.useRealTimers(); }
    expect(onProgress).toHaveBeenCalledTimes(2); // 2 transient retries before success
    expect(onProgress.mock.calls[0][0]).toContain('retrying 1/10');
    expect(onProgress.mock.calls[1][0]).toContain('retrying 2/10');
    expect(onProgress.mock.calls[0][0]).toMatch(/in \d+s/); // the wait is surfaced too
  });
});

describe('SA4E-454 — a user Stop (AbortSignal) escapes a long backoff', () => {
  it('exits promptly when the signal aborts mid-backoff (no 148s hang, no 10 retries)', async () => {
    const chat = vi.fn(async () => { throw new Error(E429); });
    const c = new AbortController();
    vi.useFakeTimers();
    try {
      const pending = decideStrategy(provider(chat), 'review project', 'backend/src', { signal: c.signal });
      await vi.advanceTimersByTimeAsync(500); // into the first backoff (1–2s)
      c.abort(); // user presses Stop
      await vi.advanceTimersByTimeAsync(1000); // a few 250ms chunks → escapes
      expect((await pending).strategy).toBe('direct'); // fail-open, NOT hung
      expect(chat).toHaveBeenCalledTimes(1); // never reached the 10-retry allowance
    } finally { vi.useRealTimers(); }
  });

  it('an already-aborted signal does not start a retry at all', async () => {
    const chat = vi.fn(async () => { throw new Error(E429); });
    const c = new AbortController();
    c.abort();
    vi.useFakeTimers();
    try {
      const pending = decideStrategy(provider(chat), 'review project', 'backend/src', { signal: c.signal });
      await vi.advanceTimersByTimeAsync(2_000_000);
      expect((await pending).strategy).toBe('direct');
      expect(chat).toHaveBeenCalledTimes(1); // the pre-retry abort check fired
    } finally { vi.useRealTimers(); }
  });
});