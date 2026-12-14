/**
 * SA4E-454 Đợt 2 — 1D-4a: the HARD skeleton cap per context window.
 * nCtx ≤ 16384 ⇒ undefined (staticBudget cap rules, byte-exact);
 * 16385..32768 ⇒ 24_000 tokens; 32769..65536 ⇒ 36_000; ≥65537 ⇒ 48_000.
 * The provider applies min(skeletonCap(staticBudget), floor(hardCapChars/4)).
 */
import { describe, it, expect } from 'vitest';
import { skeletonHardCapChars, skeletonHardCapTokens } from '../skeleton-hard-cap.js';
import { CORPUS_APP, fakeLocator, makeProvider, setupSkeletonProviderFixture, spyExtractor, root } from './skeleton-provider-harness.js';

setupSkeletonProviderFixture();

describe('SA4E-454 1D-4a — skeletonHardCap tiers', () => {
  it('≤16384 / undefined ⇒ undefined (no hard cap)', () => {
    expect(skeletonHardCapChars(undefined)).toBeUndefined();
    expect(skeletonHardCapChars(8960)).toBeUndefined();
    expect(skeletonHardCapChars(16384)).toBeUndefined();
    expect(skeletonHardCapTokens(16384)).toBeUndefined();
  });

  it('16385..32768 ⇒ 96_000 chars (24_000 tokens)', () => {
    expect(skeletonHardCapChars(16385)).toBe(96_000);
    expect(skeletonHardCapChars(32768)).toBe(96_000);
    expect(skeletonHardCapTokens(32768)).toBe(24_000);
  });

  it('32769..65536 ⇒ 144_000 chars (36_000 tokens)', () => {
    expect(skeletonHardCapChars(32769)).toBe(144_000);
    expect(skeletonHardCapChars(65536)).toBe(144_000);
    expect(skeletonHardCapTokens(65536)).toBe(36_000);
  });

  it('≥65537 ⇒ 192_000 chars (48_000 tokens)', () => {
    expect(skeletonHardCapChars(65537)).toBe(192_000);
    expect(skeletonHardCapChars(200_000)).toBe(192_000);
    expect(skeletonHardCapTokens(128_000)).toBe(48_000);
  });
});

describe('SA4E-454 1D-4a — provider applies min(static cap, hard cap)', () => {
  // staticBudget 100_000 ⇒ skeletonCap = 70_000 tokens.
  it('nCtx=16384: cap stays the static 70% cap (byte-exact old behaviour)', async () => {
    const { spy, calls } = spyExtractor();
    await makeProvider(fakeLocator(CORPUS_APP), spy).getSections(root, 100_000, [], 16384);
    expect(calls[0].maxTokens).toBe(70_000 - 1);
  });

  it('nCtx=32768: cap clamped to the 24_000-token hard cap', async () => {
    const { spy, calls } = spyExtractor();
    await makeProvider(fakeLocator(CORPUS_APP), spy).getSections(root, 100_000, [], 32768);
    expect(calls[0].maxTokens).toBe(24_000 - 1);
  });

  it('nCtx=128000: cap clamped to the 48_000-token hard cap', async () => {
    const { spy, calls } = spyExtractor();
    await makeProvider(fakeLocator(CORPUS_APP), spy).getSections(root, 100_000, [], 128_000);
    expect(calls[0].maxTokens).toBe(48_000 - 1);
  });

  it('nCtx undefined: no hard cap (static cap only)', async () => {
    const { spy, calls } = spyExtractor();
    await makeProvider(fakeLocator(CORPUS_APP), spy).getSections(root, 100_000, []);
    expect(calls[0].maxTokens).toBe(70_000 - 1);
  });

  it('small staticBudget still wins when below the hard cap', async () => {
    const { spy, calls } = spyExtractor();
    // skeletonCap(19668) = 13_767 < 24_000 ⇒ the static cap applies.
    await makeProvider(fakeLocator(CORPUS_APP), spy).getSections(root, 19_668, [], 32768);
    expect(calls[0].maxTokens).toBe(13_767 - 1);
  });
});
