/**
 * The benchmark recall / latency statistics — SA4E-467 unit tests (TDD §9.3).
 *
 * The regression guard: the published artefact carried 200 `null` entries in
 * `recall.perQuery` because the script read `.recall` from a list of ids.
 * The computation AND the publication now live in ONE pure module, so the
 * per-query series is always the RAW numbers.
 */
import { describe, it, expect } from 'vitest';
import {
  netRatio,
  percentile,
  publishRecall,
  publishSweep,
  ratio,
  recallAt10,
  summariseLatency,
} from '../benchmark-recall.js';

describe('SA4E-467 recallAt10', () => {
  it('returns the RAW per-query series — never null / undefined', () => {
    const exact = [[1, 2, 3, 4, 5, 6, 7, 8, 9, 10], [11, 12, 13, 14, 15, 16, 17, 18, 19, 20]];
    const ann = [[1, 2, 3, 4, 5, 6, 7, 8, 9, 10], [11, 12, 13, 14, 15, 16, 17, 18, 19, 99]];
    const stats = recallAt10(exact, ann);
    expect(stats.perQuery).toHaveLength(2);
    expect(stats.perQuery.every((v) => typeof v === 'number' && !Number.isNaN(v))).toBe(true);
    expect(stats.perQuery).toEqual([1, 0.9]);
  });

  it('computes the mean, the min, the p5 and the p50 of the series', () => {
    const exact = [[1, 2, 3, 4, 5, 6, 7, 8, 9, 10]];
    const ann = [[1, 2, 3, 4, 5, 6, 7, 8, 9, 10]];
    const perfect = recallAt10(exact, ann);
    expect(perfect.mean).toBe(1);
    expect(perfect.min).toBe(1);
    expect(perfect.p5).toBe(1);
    expect(perfect.p50).toBe(1);

    const none = recallAt10(exact, [[90, 91, 92, 93, 94, 95, 96, 97, 98, 99]]);
    expect(none.mean).toBe(0);
    expect(none.min).toBe(0);
    expect(none.perQuery).toEqual([0]);
  });

  it('treats a missing ANN result as zero hits (no NaN in the report)', () => {
    const stats = recallAt10([[1, 2, 3, 4, 5, 6, 7, 8, 9, 10]], []);
    expect(stats.perQuery).toEqual([0]);
    expect(Number.isNaN(stats.mean)).toBe(false);
  });
});

describe('SA4E-467 the published recall section', () => {
  it('publishes the real per-query series of the chosen ef_search', () => {
    const perQuery = [1, 0.9, 0.8, 0.7];
    const published = publishRecall({
      efSearch: 80,
      recall: { mean: 0.85, min: 0.7, p5: 0.7, p50: 0.85, perQuery },
      latency: { count: 4, p50: 1, p95: 2, p99: 3, max: 3, meanMs: 1.5 },
    });
    expect(published.perQuery).toEqual(perQuery);
    expect(published.perQuery).not.toContain(null);
    expect(published.perQueryCount).toBe(4);
    expect(published.perQueryMin).toBe(0.7);
    expect(published.perQueryP5).toBe(0.7);
    expect(published.perQueryP50).toBe(0.85);
    expect(published.chosenEfSearch).toBe(80);
  });

  it('publishes min / p5 / p50 + both ratios for every sweep point', () => {
    const points = [40, 80].map((ef) => ({
      efSearch: ef,
      recall: { mean: 0.95, min: 0.6, p5: 0.7, p50: 1, perQuery: [0.6, 1] },
      latency: { count: 2, p50: 7, p95: 8, p99: 9, max: 9, meanMs: 7.5 },
    }));
    const sweep = publishSweep(points, 38, { exactP95Ms: 2, annP95Ms: 1 });
    expect(sweep).toHaveLength(2);
    expect(sweep[0].recallP5).toBe(0.7);
    expect(sweep[0].perQueryMin).toBe(0.6);
    expect(sweep[0].perQueryP5).toBe(0.7);
    expect(sweep[0].perQueryP50).toBe(1);
    expect(sweep[0].p95Ratio).toBe(4.75);
    expect(sweep[0].p95RatioNet).toBe(5.14);
  });
});

describe('SA4E-467 the latency summary + the ratios', () => {
  it('summarises a latency series', () => {
    const stats = summariseLatency([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    expect(stats.count).toBe(10);
    // The floor(q × n) convention (the same one the script used before).
    expect(stats.p50).toBe(6);
    expect(stats.p95).toBe(10);
    expect(stats.max).toBe(10);
    expect(stats.meanMs).toBe(5.5);
  });

  it('keeps the raw ratio and adds the net ratio (overhead removed from BOTH sides)', () => {
    expect(ratio(38, 8)).toBe(4.75);
    expect(netRatio(38, 8, 2, 1)).toBe(5.14);
    // A pathological overhead can never produce a negative ratio.
    expect(netRatio(10, 2, 20, 5)).toBeGreaterThan(0);
  });

  it('reads the percentile with the floor(q × n) convention', () => {
    const sorted = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
    expect(percentile(sorted, 0.5)).toBe(6);
    expect(percentile(sorted, 0.95)).toBe(10);
    expect(percentile([], 0.5)).toBe(0);
  });
});
