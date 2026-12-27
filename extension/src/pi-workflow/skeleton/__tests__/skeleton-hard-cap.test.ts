/**
 * SA4E-454 Đợt 2 — 1D-4a: the HARD skeleton cap per context window.
 * nCtx ≤ 16384 ⇒ undefined (staticBudget cap rules, byte-exact);
 * 16385..32768 ⇒ 24_000 CHARS (6_000 tokens); 32769..65536 ⇒ 36_000 chars
 * (9_000 tokens); ≥65537 ⇒ 48_000 chars (12_000 tokens) — spec RFC dòng 80/141
 * đơn vị là CHARS. The provider applies min(skeletonCap(staticBudget), floor(hardCapChars/4)).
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

  it('16385..32768 ⇒ 24_000 chars (6_000 tokens) — spec: CHARS', () => {
    expect(skeletonHardCapChars(16385)).toBe(24_000);
    expect(skeletonHardCapChars(32768)).toBe(24_000);
    expect(skeletonHardCapTokens(32768)).toBe(6_000);
  });

  it('32769..65536 ⇒ 36_000 chars (9_000 tokens) — spec: CHARS', () => {
    expect(skeletonHardCapChars(32769)).toBe(36_000);
    expect(skeletonHardCapChars(65536)).toBe(36_000);
    expect(skeletonHardCapTokens(65536)).toBe(9_000);
  });

  it('≥65537 ⇒ 48_000 chars (12_000 tokens) — cắt skeleton 198K chars xuống 48K chars', () => {
    expect(skeletonHardCapChars(65537)).toBe(48_000);
    expect(skeletonHardCapChars(200_000)).toBe(48_000);
    expect(skeletonHardCapTokens(128_000)).toBe(12_000);
  });
});

describe('SA4E-454 1D-4a — provider applies min(static cap, hard cap)', () => {
  // staticBudget 100_000 ⇒ skeletonCap = 70_000 tokens.
  it('nCtx=16384: cap stays the static 70% cap (byte-exact old behaviour)', async () => {
    const { spy, calls } = spyExtractor();
    await makeProvider(fakeLocator(CORPUS_APP), spy).getSections(root, 100_000, [], 16384);
    expect(calls[0].maxTokens).toBe(70_000 - 1);
  });

  it('nCtx=32768: cap clamped to the 6_000-token hard cap (24_000 chars)', async () => {
    const { spy, calls } = spyExtractor();
    await makeProvider(fakeLocator(CORPUS_APP), spy).getSections(root, 100_000, [], 32768);
    expect(calls[0].maxTokens).toBe(6_000 - 1);
  });

  it('nCtx=128000: cap clamped to the 12_000-token hard cap (48_000 chars)', async () => {
    const { spy, calls } = spyExtractor();
    await makeProvider(fakeLocator(CORPUS_APP), spy).getSections(root, 100_000, [], 128_000);
    expect(calls[0].maxTokens).toBe(12_000 - 1);
  });

  it('nCtx undefined: no hard cap (static cap only)', async () => {
    const { spy, calls } = spyExtractor();
    await makeProvider(fakeLocator(CORPUS_APP), spy).getSections(root, 100_000, []);
    expect(calls[0].maxTokens).toBe(70_000 - 1);
  });

  it('small staticBudget still wins when below the 6_000-token hard cap', async () => {
    const { spy, calls } = spyExtractor();
    // skeletonCap(8000) = 5_600 < 6_000 ⇒ the static cap applies (review note:
    // the fixture must sit BELOW the 6_000-token hard cap).
    await makeProvider(fakeLocator(CORPUS_APP), spy).getSections(root, 8_000, [], 32768);
    expect(calls[0].maxTokens).toBe(5_600 - 1);
  });
});
