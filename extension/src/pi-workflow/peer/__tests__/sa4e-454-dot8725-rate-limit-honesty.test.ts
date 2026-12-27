/**
 * SA4E-454 dot 8.7.25 — the two halves of the rate-limit fix:
 *  - Fix 1+2: the 429 recreate backoff is EXPONENTIAL (30s → 60s → 120s → 180s
 *    cap), reset by a clean round. dot 8.7.8's FIXED 30s gap re-collided with a
 *    longer rate-limit window, so the verifier died repeatedly and the budget
 *    abandoned it UNVERIFIED (live session `28c9e0e1`).
 *  - Fix 3: the closing directives distinguish HOST-SOURCE-CHECKED (submit-time
 *    quote match) from INDEPENDENT verification (the later-round checker) — a
 *    scope whose checker died must NEVER be headlined "100% verified".
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('../delegation-blocking.js', () => ({
  runOneRound: vi.fn(),
  budgetExpired: vi.fn(() => false),
  budgetGapRound: vi.fn((round: number, specs: unknown[]) => ({ round, specs, results: [] })),
  quoteMatchedScopes: vi.fn(() => new Set<string>()),
}));
vi.mock('../delegation-round-policy.js', () => ({ nextRoundSpecs: vi.fn() }));
vi.mock('../../../pi-agent/context-retrieval/search-provider.js', () => ({ sleep: vi.fn(async () => {}) }));

import { runOneRound } from '../delegation-blocking.js';
import { nextRoundSpecs } from '../delegation-round-policy.js';
import { sleep } from '../../../pi-agent/context-retrieval/search-provider.js';
import {
  runBudgetedRounds, rateLimitBackoffMs, RATE_LIMIT_BACKOFF_MAX_MS, RECREATE_RATE_LIMIT_DELAY_MS,
} from '../delegation-budgeted-rounds.js';
import { VI_CLOSING_DIRECTIVE, EN_CLOSING_DIRECTIVE } from '../coordinator-language.js';
import type { DelegationRound } from '../delegation-rounds.js';
import type { DelegateContext } from '../delegation-context.js';

const SPEC = { role: 'dev-agent', task: 'review', title: 'dev-agent → backend/src' };
const ctx = {} as DelegateContext;
const E429 = 'RATE_LIMITED: HTTP 429 Too Many Requests';

const roundOf = (round: number, error?: string): DelegationRound => ({
  round,
  specs: [SPEC],
  results: [{
    workerId: 'w1', role: 'dev-agent', title: SPEC.title, status: error ? 'rejected' : 'fulfilled',
    output: error ? '' : 'FINDINGS: 0', evidenceIds: [], ...(error ? { error } : {}),
  }],
});

describe('rateLimitBackoffMs — exponential 429 backoff (dot 8.7.25)', () => {
  it('grows 30s → 60s → 120s and caps at 180s; n=1 keeps the dot 8.7.8 gap', () => {
    expect(rateLimitBackoffMs(1)).toBe(RECREATE_RATE_LIMIT_DELAY_MS);
    expect(rateLimitBackoffMs(2)).toBe(60_000);
    expect(rateLimitBackoffMs(3)).toBe(120_000);
    expect(rateLimitBackoffMs(4)).toBe(RATE_LIMIT_BACKOFF_MAX_MS);
    expect(rateLimitBackoffMs(9)).toBe(RATE_LIMIT_BACKOFF_MAX_MS);
  });
});

describe('runBudgetedRounds — consecutive 429 rounds back off further', () => {
  beforeEach(() => {
    vi.mocked(runOneRound).mockReset();
    vi.mocked(nextRoundSpecs).mockReset();
    vi.mocked(sleep).mockReset();
    vi.mocked(sleep).mockResolvedValue();
  });

  it('waits 30s then 60s across two consecutive 429 rounds', async () => {
    vi.mocked(runOneRound)
      .mockResolvedValueOnce({ round: 1, specs: [SPEC], results: roundOf(1, E429).results })
      .mockResolvedValueOnce({ round: 2, specs: [SPEC], results: roundOf(2, E429).results })
      .mockResolvedValueOnce({ round: 3, specs: [SPEC], results: roundOf(3).results });
    vi.mocked(nextRoundSpecs)
      .mockReturnValueOnce([SPEC]).mockReturnValueOnce([SPEC]).mockReturnValueOnce([]);
    await runBudgetedRounds(ctx, [SPEC], Date.now(), undefined);
    expect(sleep).toHaveBeenNthCalledWith(1, RECREATE_RATE_LIMIT_DELAY_MS);
    expect(sleep).toHaveBeenNthCalledWith(2, 60_000);
    expect(sleep).toHaveBeenCalledTimes(2);
  });

  it('a clean round RESETS the streak (the next 429 waits 30s again)', async () => {
    vi.mocked(runOneRound)
      .mockResolvedValueOnce({ round: 1, specs: [SPEC], results: roundOf(1, E429).results })
      .mockResolvedValueOnce({ round: 2, specs: [SPEC], results: roundOf(2).results })
      .mockResolvedValueOnce({ round: 3, specs: [SPEC], results: roundOf(3, E429).results })
      .mockResolvedValueOnce({ round: 4, specs: [SPEC], results: roundOf(4).results });
    vi.mocked(nextRoundSpecs)
      .mockReturnValueOnce([SPEC]).mockReturnValueOnce([SPEC]).mockReturnValueOnce([SPEC]).mockReturnValueOnce([]);
    await runBudgetedRounds(ctx, [SPEC], Date.now(), undefined);
    expect(sleep).toHaveBeenNthCalledWith(1, RECREATE_RATE_LIMIT_DELAY_MS);
    expect(sleep).toHaveBeenNthCalledWith(2, RECREATE_RATE_LIMIT_DELAY_MS);
    expect(sleep).toHaveBeenCalledTimes(2);
  });
});

describe('closing directives — verification honesty (dot 8.7.25 Fix 3)', () => {
  it('VI + EN separate host-source-checked from independent verification (one line)', () => {
    for (const d of [VI_CLOSING_DIRECTIVE, EN_CLOSING_DIRECTIVE]) {
      expect(d).not.toContain('\n');
      expect(d).toContain('HOST-SOURCE-CHECKED');
      expect(d).toContain('100%');
    }
    expect(VI_CLOSING_DIRECTIVE).toContain('verify ĐỘC LẬP');
    expect(VI_CLOSING_DIRECTIVE).toContain('THẤT BẠI/chưa xong');
    expect(EN_CLOSING_DIRECTIVE).toContain('INDEPENDENT verification');
    expect(EN_CLOSING_DIRECTIVE).toContain('independent verification FAILED/pending');
  });
});