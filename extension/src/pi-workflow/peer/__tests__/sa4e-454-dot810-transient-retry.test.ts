/**
 * SA4E-454 dot 8.7.10 — the transient family worth WAITING on is wider than
 * 429: timeouts, connection hiccups and gateway 5xx all get the wait+retry
 * treatment; aborts/auth/bad-requests do not.
 *
 * dot 8.7.14: the whole-turn retry (`runTurnWith429Retry`) was REPLACED by the
 * LLM-CALL-level retry inside the peer session executor (OpenCode semantics —
 * a recovered call CONTINUES the turn). The timeout-retry behaviours now live
 * in `sa4e-454-dot814-llm-call-retry.test.ts`; this file keeps the predicate
 * + the StrategyDecider coverage.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { isTransientText } from '../peer-transient-policy.js';
import { decideStrategy } from '../strategy-decider.js';
import type { LlmProvider } from '../../../mcp/llm-provider';

describe('isTransientText — what is worth waiting on', () => {
  it('timeouts, connection errors and gateway 5xx are transient', () => {
    expect(isTransientText('request timeout after 60000ms')).toBe(true);
    expect(isTransientText('ETIMEDOUT')).toBe(true);
    expect(isTransientText('fetch failed: ECONNRESET')).toBe(true);
    expect(isTransientText('ECONNREFUSED 127.0.0.1:1234')).toBe(true);
    expect(isTransientText('OpenAI API error 503: Service Unavailable')).toBe(true);
    expect(isTransientText('HTTP 504 Gateway Timeout')).toBe(true);
    expect(isTransientText('socket hang up')).toBe(true);
  });

  it('429 stays transient; aborts and hard failures are NOT', () => {
    expect(isTransientText('HTTP 429 Too Many Requests')).toBe(true);
    expect(isTransientText('Aborted')).toBe(false);
    expect(isTransientText('AbortError: request aborted')).toBe(false);
    expect(isTransientText('OpenAI API error 401: invalid api key')).toBe(false);
    expect(isTransientText('boom — the tool crashed')).toBe(false);
  });
});

describe('the StrategyDecider retries a TIMEOUT too (dot 8.7.10)', () => {
  afterEach(() => vi.useRealTimers());

  it('retries 2 timeouts then DELEGATES on the third call', async () => {
    const chat = vi.fn()
      .mockRejectedValueOnce(new Error('request timeout after 60000ms'))
      .mockRejectedValueOnce(new Error('ETIMEDOUT'))
      .mockResolvedValueOnce('{"strategy":"delegate","reason":"r","scopes":["backend/src"],"mode":"blocking","roles":["dev-agent"]}');
    vi.useFakeTimers();
    try {
      const p = decideStrategy(
        { isAvailable: async () => true, getContextWindow: () => 128000, chat } as unknown as LlmProvider,
        'review project', 'backend/src',
      );
      await vi.advanceTimersByTimeAsync(180_000);
      const d = await p;
      expect(chat).toHaveBeenCalledTimes(3);
      expect(d.strategy).toBe('delegate');
    } finally {
      vi.useRealTimers();
    }
  });
});
