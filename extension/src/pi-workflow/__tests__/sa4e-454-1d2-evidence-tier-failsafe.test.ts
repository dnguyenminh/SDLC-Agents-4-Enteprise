/**
 * SA4E-454 Đợt 1 — evidence-compactor fail-safe tier (1B-C fix).
 *
 * `isSmallTier` must be true for undefined / NaN / non-finite / ≤16384 windows,
 * so an unknown window can never silently select the LOOSER big-tier
 * thresholds (0.8 / 0.5) instead of the legacy small-tier ones (0.75 / 0.7).
 */
import { describe, it, expect } from 'vitest';
import { evictToolResultsByScore } from '../transcript-compaction/evidence-compactor.js';

/** Chars-as-tokens estimator so the fixture sizes are exact. */
const lenTokens = (text: string): number => text.length;

/** One evictable mem_search result + one protected trailing result. */
function fixtureMessages(): never {
  return [
    { role: 'user', content: 'research the module' },
    { role: 'assistant', content: [{ type: 'toolCall', id: 'c1', name: 'mem_search', arguments: { q: 'x' } }] },
    { role: 'toolResult', toolCallId: 'c1', content: 'E'.repeat(70), isError: false },
    { role: 'assistant', content: [{ type: 'toolCall', id: 'c2', name: 'mem_search', arguments: { q: 'y' } }] },
    { role: 'toolResult', toolCallId: 'c2', content: 'recent', isError: false },
  ] as never;
}

/** A budget whose 75%..80% band the fixture's tokens fall into. */
function bandBudget(): number {
  const probe = evictToolResultsByScore(fixtureMessages(), 1_000_000, { estimateTokens: lenTokens });
  return Math.floor(probe.tokensBefore / 0.775); // tokensBefore ∈ (0.75·B, 0.8·B]
}

describe('SA4E-454 1D-2 — evidence-compactor isSmallTier fail-safe', () => {
  it('undefined / NaN / 0 / negative nCtx behave EXACTLY like 16384 (small tier)', () => {
    const budget = bandBudget();
    const small = evictToolResultsByScore(fixtureMessages(), budget, { estimateTokens: lenTokens, nCtx: 16384 });
    const variants = [
      evictToolResultsByScore(fixtureMessages(), budget, { estimateTokens: lenTokens }),
      evictToolResultsByScore(fixtureMessages(), budget, { estimateTokens: lenTokens, nCtx: Number.NaN }),
      evictToolResultsByScore(fixtureMessages(), budget, { estimateTokens: lenTokens, nCtx: Number.POSITIVE_INFINITY }),
      evictToolResultsByScore(fixtureMessages(), budget, { estimateTokens: lenTokens, nCtx: 0 }),
      evictToolResultsByScore(fixtureMessages(), budget, { estimateTokens: lenTokens, nCtx: -1 }),
    ];
    for (const v of variants) expect(v).toEqual(small);
  });

  it('the fixture really sits in the 75%..80% band: small tier evicts, 32K does not', () => {
    const budget = bandBudget();
    const small = evictToolResultsByScore(fixtureMessages(), budget, { estimateTokens: lenTokens, nCtx: 16384 });
    const big = evictToolResultsByScore(fixtureMessages(), budget, { estimateTokens: lenTokens, nCtx: 32768 });

    expect(small.tokensBefore).toBeGreaterThan(budget * 0.75);
    expect(small.tokensBefore).toBeLessThanOrEqual(budget * 0.8);
    expect(small.evictedCount).toBeGreaterThan(0); // threshold 0.75 crossed
    expect(big.evictedCount).toBe(0);               // threshold 0.8 not crossed
    expect(big).not.toEqual(small);
  });
});
