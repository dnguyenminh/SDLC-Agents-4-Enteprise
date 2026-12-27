/**
 * SA4E-454 dot 8.7.8 — the coordinator RE-ACTIVATES a 429-dead subagent tab
 * only AFTER the rate-limit window resets.
 *
 * Live evidence (session `01a2843d`): every recreate of a 429-dead worker
 * re-collided with the same rate-limit window and died again, so the death
 * budget abandoned the scope. The round loop must WAIT between a 429 round
 * and the recreate round; a clean (non-429) round must NOT wait.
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
import { runBudgetedRounds, roundHadRateLimitDeath, RECREATE_RATE_LIMIT_DELAY_MS } from '../delegation-budgeted-rounds.js';
import type { DelegationRound } from '../delegation-rounds.js';
import type { DelegateContext } from '../delegation-context.js';

const SPEC = { role: 'dev-agent', task: 'review', title: 'dev-agent → backend/src' };
const ctx = {} as DelegateContext;
const E429 = 'RATE_LIMITED: HTTP 429 {"status":429,"title":"Too Many Requests"}';

const roundOf = (round: number, error?: string): DelegationRound => ({
  round,
  specs: [SPEC],
  results: [{ workerId: 'w1', role: 'dev-agent', title: SPEC.title, status: error ? 'rejected' : 'fulfilled',
    output: error ? '' : 'FINDINGS: 0', evidenceIds: [], ...(error ? { error } : {}) }],
});

describe('roundHadRateLimitDeath — a 429 death is recognised across categories', () => {
  it('true for a raw 429 / RATE_LIMITED-tagged error, false otherwise', () => {
    expect(roundHadRateLimitDeath(roundOf(1, 'HTTP 429 Too Many Requests'))).toBe(true);
    expect(roundHadRateLimitDeath(roundOf(1, E429))).toBe(true);
    expect(roundHadRateLimitDeath(roundOf(1, 'REPETITIVE_TOOL_LOOP: doom'))).toBe(false);
    expect(roundHadRateLimitDeath(roundOf(1))).toBe(false);
  });
});

describe('runBudgetedRounds — the recreate round waits out the 429 window', () => {
  beforeEach(() => {
    vi.mocked(runOneRound).mockReset();
    vi.mocked(nextRoundSpecs).mockReset();
    vi.mocked(sleep).mockReset();
    vi.mocked(sleep).mockResolvedValue();
  });

  it('sleeps RECREATE_RATE_LIMIT_DELAY_MS between a 429 round and the recreate round', async () => {
    vi.mocked(runOneRound)
      .mockResolvedValueOnce({ round: 1, specs: [SPEC], results: roundOf(1, E429).results })
      .mockResolvedValueOnce({ round: 2, specs: [SPEC], results: roundOf(2).results });
    vi.mocked(nextRoundSpecs)
      .mockReturnValueOnce([SPEC]) // round 1 → recreate spec exists
      .mockReturnValueOnce([]); // round 2 → done
    await runBudgetedRounds(ctx, [SPEC], Date.now(), undefined);
    expect(sleep).toHaveBeenCalledTimes(1);
    expect(sleep).toHaveBeenCalledWith(RECREATE_RATE_LIMIT_DELAY_MS);
    expect(runOneRound).toHaveBeenCalledTimes(2);
  });

  it('does NOT wait after a clean round (no 429 deaths)', async () => {
    vi.mocked(runOneRound).mockResolvedValueOnce({ round: 1, specs: [SPEC], results: roundOf(1).results });
    vi.mocked(nextRoundSpecs).mockReturnValueOnce([]);
    await runBudgetedRounds(ctx, [SPEC], Date.now(), undefined);
    expect(sleep).not.toHaveBeenCalled();
  });

  it('does NOT wait when no recreate spec remains (even after a 429)', async () => {
    vi.mocked(runOneRound).mockResolvedValueOnce({ round: 1, specs: [SPEC], results: roundOf(1, E429).results });
    vi.mocked(nextRoundSpecs).mockReturnValueOnce([]);
    await runBudgetedRounds(ctx, [SPEC], Date.now(), undefined);
    expect(sleep).not.toHaveBeenCalled();
  });
});