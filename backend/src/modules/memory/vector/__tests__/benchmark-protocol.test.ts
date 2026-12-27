/**
 * The measurement protocol of the ANN benchmark — SA4E-467 unit tests.
 *
 * TDD §9.3 (P-3 / P-4 / P-8). The statistics are PURE — the CLI and this
 * suite share ONE implementation, so a published number can never drift from
 * the computed one.
 */
import { describe, it, expect } from 'vitest';
import {
  bootstrapRatioCI,
  median,
  mulberry32,
  netP95,
  netRatio,
  perQueryMedians,
  percentile,
  rawRatio,
  summariseArm,
} from '../benchmark-protocol.js';
import {
  buildExplainByEf,
  serverRatio,
} from '../benchmark-explain-by-ef.js';

describe('SA4E-467 the protocol helpers', () => {
  it('uses the floor(q * n) quantile convention (the repo convention)', () => {
    const sorted = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
    expect(percentile(sorted, 0.5)).toBe(6);
    expect(percentile(sorted, 0.95)).toBe(10);
    expect(percentile([], 0.5)).toBe(0);
  });

  it('computes the median of a series', () => {
    expect(median([5, 1, 3])).toBe(3);
    expect(median([])).toBe(0);
  });

  it('produces a deterministic PRNG (the bootstrap must be reproducible)', () => {
    const a = mulberry32(42);
    const b = mulberry32(42);
    expect([a(), a(), a()]).toEqual([b(), b(), b()]);
  });
});

describe('SA4E-467 P-3 — the per-query median', () => {
  it('takes the median of the repetitions of every query', () => {
    const medians = perQueryMedians([
      [10, 12, 11, 30, 13],
      [5, 4, 6, 4, 5],
    ]);
    expect(medians).toEqual([12, 5]);
  });

  it('keeps one median per query (never a null)', () => {
    const samples = Array.from({ length: 200 }, (_, i) => [i, i + 1, i + 2, i + 3, i + 4]);
    const medians = perQueryMedians(samples);
    expect(medians).toHaveLength(200);
    expect(medians.every((v) => typeof v === 'number' && !Number.isNaN(v))).toBe(true);
  });
});

describe('SA4E-467 P-8 — the distribution of one arm', () => {
  it('publishes p50 / p95 / p99 / max / mean over the per-query medians', () => {
    const stats = summariseArm([10, 20, 30, 40, 50]);
    expect(stats.count).toBe(5);
    expect(stats.p50).toBe(30);
    expect(stats.p95).toBe(50);
    expect(stats.p99).toBe(50);
    expect(stats.max).toBe(50);
    expect(stats.meanMs).toBe(30);
  });
});

describe('SA4E-467 P-4 — the raw and the net ratio', () => {
  it('subtracts the overhead from BOTH arms and never goes negative', () => {
    expect(netP95(10, 4)).toBe(6);
    expect(netP95(2, 4)).toBe(0.1);
    expect(netRatio(50, 10, 4, 2)).toBe(5.75);
    expect(rawRatio(50, 10)).toBe(5);
  });
});

describe('SA4E-467 P-8a — the server-side ratio (the co-primary metric)', () => {
  it('divides the server-side execution times of the two arms', () => {
    expect(serverRatio(40, 5)).toBe(8);
    expect(serverRatio(0.652, 0.082)).toBe(7.95);
  });

  it('publishes null (never 0) when a measurement is missing', () => {
    expect(serverRatio(null, 5)).toBeNull();
    expect(serverRatio(40, null)).toBeNull();
    expect(serverRatio(0, 5)).toBeNull();
    expect(serverRatio(40, 0)).toBeNull();
  });

  it('publishes one entry per swept ef_search with its server-side ratio (P-6a)', () => {
    const entries = buildExplainByEf([
      { efSearch: 40, plan: 'Index Scan', executionTimeMs: 10, usesIndex: true, usesSeqScan: false },
      { efSearch: 100, plan: 'Index Scan', executionTimeMs: 5, usesIndex: true, usesSeqScan: false },
    ], 40);
    expect(entries).toHaveLength(2);
    expect(entries[0].efSearch).toBe(40);
    expect(entries[0].ratioServer).toBe(4);
    expect(entries[1].ratioServer).toBe(8);
    expect(entries[1].usesIndex).toBe(true);
  });
});

describe('SA4E-467 P-8 — the bootstrap 95 % CI of the ratio', () => {
  it('brackets the point estimate and is reproducible', () => {
    const exact = Array.from({ length: 200 }, (_, i) => 40 + (i % 5));
    const ann = Array.from({ length: 200 }, (_, i) => 8 + (i % 3));
    const ci = bootstrapRatioCI(exact, ann, { resamples: 2000, seed: 7 });
    expect(ci.resamples).toBe(2000);
    expect(ci.lower).toBeLessThanOrEqual(ci.pointEstimate);
    expect(ci.pointEstimate).toBeLessThanOrEqual(ci.upper);
    const again = bootstrapRatioCI(exact, ann, { resamples: 2000, seed: 7 });
    expect(again).toEqual(ci);
  });

  it('keeps the pairing of the two arms (a constant ratio ⇒ a narrow CI)', () => {
    const exact = Array.from({ length: 200 }, (_, i) => 50 + (i % 2));
    const ann = Array.from({ length: 200 }, (_, i) => 10 + (i % 2));
    const ci = bootstrapRatioCI(exact, ann, { resamples: 1000, seed: 1 });
    expect(ci.lower).toBeGreaterThan(3);
    expect(ci.upper).toBeLessThan(7);
  });

  it('returns an empty interval for an empty population', () => {
    const ci = bootstrapRatioCI([], [], { resamples: 10 });
    expect(ci.pointEstimate).toBe(0);
    expect(ci.lower).toBe(0);
    expect(ci.upper).toBe(0);
  });
});
