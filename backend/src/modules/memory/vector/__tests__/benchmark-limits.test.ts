/**
 * SA4E-467 — the unit tests of the benchmark limits + the provisional block.
 *
 * TDD §9.3.4 (N4): the artefact MUST declare its limitations and MUST flag an
 * interim run as provisional (with a reason and the banner).
 */
import { describe, it, expect } from 'vitest';
import {
  INTERIM_BANNER,
  buildLimits,
  buildProvisional,
} from '../benchmark-limits.js';

describe('SA4E-467 the declared limits of the benchmark artefact', () => {
  it('declares the corpus, both query sets, the overhead and the drift', () => {
    const limits = buildLimits({
      corpusRows: 12_000,
      corpusIsSynthetic: true,
      interim: false,
      staleRows: 0,
    });
    expect(limits.length).toBeGreaterThanOrEqual(5);
    expect(limits.some((l) => l.includes('synthetic'))).toBe(true);
    expect(limits.some((l) => l.includes('QS-A'))).toBe(true);
    expect(limits.some((l) => l.includes('QS-B'))).toBe(true);
    expect(limits.some((l) => l.includes('p95RatioNet'))).toBe(true);
    expect(limits.some((l) => l.includes('drift'))).toBe(true);
    // A final run never declares an INTERIM limitation.
    expect(limits.some((l) => l.startsWith('INTERIM'))).toBe(false);
  });

  it('names the production corpus when the corpus is NOT synthetic', () => {
    const limits = buildLimits({
      corpusRows: 2_591,
      corpusIsSynthetic: false,
      interim: false,
      staleRows: 0,
    });
    expect(limits[0]).toContain('2591');
    expect(limits[0]).toContain('production corpus');
  });

  it('declares the stale corpus as an INTERIM limitation', () => {
    const limits = buildLimits({
      corpusRows: 2_591,
      corpusIsSynthetic: false,
      interim: true,
      staleRows: 581,
    });
    const interim = limits.find((l) => l.startsWith('INTERIM'));
    expect(interim).toBeTruthy();
    expect(interim).toContain('581');
    expect(interim).toContain('AC-A.4');
  });

  it('declares that a SMALL corpus does NOT demonstrate the AC-A.4 speed-up', () => {
    const small = buildLimits({
      corpusRows: 2_010,
      corpusIsSynthetic: false,
      interim: false,
      staleRows: 0,
    });
    const limit = small.find((l) => l.includes('AC-A.4 speed-up'));
    expect(limit).toBeTruthy();
    expect(limit).toContain('2010');
    // The synthetic corpus (12,000 rows) is NOT small ⇒ no such limitation.
    const synthetic = buildLimits({
      corpusRows: 14_010,
      corpusIsSynthetic: true,
      interim: false,
      staleRows: 0,
    });
    expect(synthetic.some((l) => l.includes('AC-A.4 speed-up'))).toBe(false);
  });
});

describe('SA4E-467 the provisional block of a stale-corpus run', () => {
  it('is NOT provisional for a final run', () => {
    const block = buildProvisional({ interim: false, staleRows: 0 });
    expect(block.provisional).toBe(false);
    expect(block.interim).toBe(false);
    expect(block.provisionalReason).toBeNull();
    expect(block.banner).toBeUndefined();
  });

  it('is provisional WITH a reason for an interim run', () => {
    const block = buildProvisional({ interim: true, staleRows: 581 });
    expect(block.provisional).toBe(true);
    expect(block.interim).toBe(true);
    expect(block.provisionalReason).toContain('581');
    expect(block.banner).toBe(INTERIM_BANNER);
  });

  it('keeps an explicit reason verbatim', () => {
    const block = buildProvisional({ interim: true, staleRows: 581, reason: 'G-1 failed' });
    expect(block.provisionalReason).toBe('G-1 failed');
  });

  it('uses the literal banner of TDD §9.3.4', () => {
    expect(INTERIM_BANNER).toBe('KHÔNG PHẢI BẰNG CHỨNG AC-A.4/A.5');
  });
});
