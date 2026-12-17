/**
 * SA4E-454 dot 8.7.10 — the transient family worth WAITING on is wider than
 * 429: timeouts, connection hiccups and gateway 5xx all get the wait+retry
 * treatment (worker turn + StrategyDecider); aborts/auth/bad-requests do not.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';

vi.mock('../dispatch-turn-execute.js', () => ({ runTurnWithWatchdog: vi.fn() }));

import { runTurnWithWatchdog } from '../dispatch-turn-execute.js';
import { isTransientText, runTurnWith429Retry } from '../peer-429-retry.js';
import { decideStrategy } from '../strategy-decider.js';
import type { LlmProvider } from '../../../mcp/llm-provider';
import type { TurnContext } from '../dispatch-turn-types.js';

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

const ctx = {
  peer: { tabId: 'tab-w' },
  thinking: { push: () => {}, flush: () => {} },
} as unknown as TurnContext;
const fast = { delayMs: () => 1, sleep: async () => {} };

describe('runTurnWith429Retry — the transient family beyond 429', () => {
  afterEach(() => vi.mocked(runTurnWithWatchdog).mockReset());

  it('retries a TIMEOUT and succeeds on a later attempt', async () => {
    let calls = 0;
    vi.mocked(runTurnWithWatchdog).mockImplementation(async () => {
      calls += 1;
      if (calls <= 2) throw new Error('request timeout after 60000ms');
      return { text: 'done' } as never;
    });
    const result = await runTurnWith429Retry(ctx, { ...fast, maxRetries: 3 });
    expect(result).toEqual({ text: 'done' });
    expect(calls).toBe(3);
  });

  it('tags TRANSIENT_ERROR after the retries are exhausted (not RATE_LIMITED)', async () => {
    let calls = 0;
    vi.mocked(runTurnWithWatchdog).mockImplementation(async () => {
      calls += 1;
      throw new Error('HTTP 503 Service Unavailable');
    });
    await expect(runTurnWith429Retry(ctx, { ...fast, maxRetries: 2 })).rejects.toThrow(/TRANSIENT_ERROR/);
    expect(calls).toBe(3);
  });

  it('an intentional abort is rethrown immediately (never retried)', async () => {
    let calls = 0;
    vi.mocked(runTurnWithWatchdog).mockImplementation(async () => {
      calls += 1;
      throw new Error('Aborted');
    });
    await expect(runTurnWith429Retry(ctx, fast)).rejects.toThrow('Aborted');
    expect(calls).toBe(1);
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