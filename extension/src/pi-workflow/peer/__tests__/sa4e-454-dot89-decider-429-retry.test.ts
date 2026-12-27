/**
 * SA4E-454 dot 8.7.9 — the StrategyDecider retries a provider 429 instead of
 * failing open to DIRECT on the first rate-limit hit.
 *
 * Live evidence (session `d1f5e6c7`, 17:49, nemotron cloud): the decider is
 * the FIRST model call of the turn — a 429 there killed auto-delegation
 * silently (0 subagents; the coordinator ran the whole review itself and the
 * chat looked frozen for 17+ minutes inside the 429 cooldowns).
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { decideStrategy } from '../strategy-decider.js';
import type { LlmProvider } from '../../../mcp/llm-provider';

const DECISION =
  '{"strategy":"delegate","reason":"broad review","scopes":["backend/src"],' +
  '"mode":"blocking","roles":["sa-agent","dev-agent"]}';

const provider = (chat: ReturnType<typeof vi.fn>): LlmProvider =>
  ({ isAvailable: async () => true, getContextWindow: () => 128000, chat } as unknown as LlmProvider);

/** Runs the decider while pushing the fake clock through every 429 backoff. */
async function runUnderFakeTimers(chat: ReturnType<typeof vi.fn>) {
  vi.useFakeTimers();
  try {
    const pending = decideStrategy(provider(chat), 'review project', 'backend/src');
    // SA4E-454: the decider retries via peer429DelayMs, whose cap is now 180s
    // (peer-transient-policy.ts) — 10 retries can wait up to ~794s, so advance
    // well past the worst-case total backoff.
    await vi.advanceTimersByTimeAsync(2_000_000);
    return await pending;
  } finally {
    vi.useRealTimers();
  }
}

describe('SA4E-454 dot 8.7.9 — the decider retries a 429 instead of failing open to DIRECT', () => {
  afterEach(() => vi.useRealTimers());

  it('retries 429s and DELEGATES once the provider answers (2 retries, then success)', async () => {
    const chat = vi.fn()
      .mockRejectedValueOnce(new Error('HTTP 429 Too Many Requests'))
      .mockRejectedValueOnce(new Error('HTTP 429 Too Many Requests'))
      .mockResolvedValueOnce(DECISION);
    const d = await runUnderFakeTimers(chat);
    expect(chat).toHaveBeenCalledTimes(3);
    expect(d.strategy).toBe('delegate');
    expect(d.roles).toEqual(['sa-agent', 'dev-agent']);
  });

  it('fails open to DIRECT after the retries are exhausted (dot 8.7.11: 1 initial + 10 retries)', async () => {
    const chat = vi.fn(async () => { throw new Error('HTTP 429 {"status":429,"title":"Too Many Requests"}'); });
    const d = await runUnderFakeTimers(chat);
    expect(chat).toHaveBeenCalledTimes(11); // 1 initial + DECIDER_429_RETRIES (aligned with OpenCode)
    expect(d.strategy).toBe('direct');
    expect(d.reason).toBe('fail-open');
  });

  it('a NON-429 error fails open immediately (1 call — the old behaviour)', async () => {
    const chat = vi.fn(async () => { throw new Error('boom — the tool crashed'); });
    const d = await runUnderFakeTimers(chat);
    expect(chat).toHaveBeenCalledTimes(1);
    expect(d.strategy).toBe('direct');
  });
});