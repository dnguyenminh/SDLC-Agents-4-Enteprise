/**
 * The V-6′ criterion — SA4E-467 unit tests (TDD §4.8.3.1).
 *
 * S-1 / D19 (v3.1) — the withdrawn V-6 ("every sampled row ≥ 0,95") could
 * never pass on its own corpus: the chartered drift is 41,74 % ⇒ a 50-row
 * sample contains ≈17 rows below 0,95. V-6′ replaces it with a
 * DRIFT-INVARIANT gate:
 *
 *   (a) the mismatch floor — `p05(cosine) ≥ 0,60` AND `median(cosine) ≥ 0,90`;
 *   (b) the drift self-consistency — `|r_s − r_pop| ≤ 0,20 + 1,96·√(r_pop·(1−r_pop)/n)`
 *       where `r_pop` is the V-10 rate measured IN THE SAME RUN over the SAME
 *       population (D26).
 *
 * M8 — an empty sample is `passed: null` + "not measured" (never a failure).
 * M9 — a non-finite cosine is NOT comparable ⇒ fail-closed.
 */
import { describe, it, expect } from 'vitest';
import {
  percentile,
  toleranceBand,
} from '../../../../../scripts/kb-vector-store/lib/verify/verify-sampling.mjs';
import {
  evaluateV6Prime,
  V6P_CRITERION,
  V6P_MEDIAN_FLOOR,
  V6P_MISMATCH_FLOOR,
} from '../../../../../scripts/kb-vector-store/lib/verify/verify-v6prime.mjs';

const POPULATION = { filter: 'provenance_source = legacy_bytea_converted AND embedding IS NOT NULL AND needs_reindex = false', count: 2010 };

/** A sample of `n` rows with the given cosine. */
function sample(cosines: number[]) {
  return cosines.map((cosine, index) => ({ entry_id: index + 1, cosine }));
}

/** The drift measurement of the SAME run over the SAME population. */
function drift(driftedRate: number, count = 2010) {
  return { filter: POPULATION.filter, count, driftedRate };
}

describe('SA4E-467 V-6′ — the percentile (PERCENTILE.INC — the linear interpolation)', () => {
  it('interpolates between the two neighbours', () => {
    expect(percentile([1, 2, 3, 4], 0.5)).toBeCloseTo(2.5, 10);
    expect(percentile([1, 2, 3, 4], 0.05)).toBeCloseTo(1.15, 10);
    expect(percentile([1, 2, 3, 4], 0)).toBe(1);
    expect(percentile([1, 2, 3, 4], 1)).toBe(4);
  });

  it('returns null for an empty sample (never a silent 0)', () => {
    expect(percentile([], 0.5)).toBeNull();
    expect(percentile([Number.NaN], 0.5)).toBeNull();
  });

  it('ignores the non-finite values', () => {
    expect(percentile([1, Number.NaN, 3], 0.5)).toBeCloseTo(2, 10);
  });
});

describe('SA4E-467 V-6′ — the tolerance band of part (b)', () => {
  it('computes 0,20 + 1,96 · √(r·(1−r)/n) and publishes BOTH ends', () => {
    const band = toleranceBand(0.5, 100);
    expect(band.halfWidth).toBeCloseTo(0.2 + 1.96 * Math.sqrt(0.25 / 100), 6);
    expect(band.lower).toBeCloseTo(0.5 - band.halfWidth, 6);
    expect(band.upper).toBeCloseTo(0.5 + band.halfWidth, 6);
  });

  it('returns null when the band is not computable', () => {
    expect(toleranceBand(0.5, 0)).toBeNull();
    expect(toleranceBand(Number.NaN, 10)).toBeNull();
  });
});

describe('SA4E-467 M8 — an empty sample is NOT a failure', () => {
  it('reports `passed: null` + the label "not measured"', () => {
    const verdict = evaluateV6Prime([], { requested: 50, population: POPULATION, drift: drift(0.4174) });
    expect(verdict.passed).toBeNull();
    expect(verdict.label).toBe('not measured');
    expect(verdict.measured).toBe(false);
    expect(verdict.n).toBe(0);
    expect(verdict.p05).toBeNull();
    expect(verdict.p50).toBeNull();
  });
});

describe('SA4E-467 V-6′ — the drift-invariant verdict', () => {
  it('PASSES on the drift fixture (the drift does NOT block the measurement)', () => {
    const rows = [...Array(20).fill(0.93), ...Array(30).fill(0.99)];
    const verdict = evaluateV6Prime(sample(rows), {
      requested: 50, population: POPULATION, drift: drift(0.4),
    });
    expect(verdict.passed).toBe(true);
    expect(verdict.label).toBe('pass');
    expect(verdict.p05).toBeCloseTo(0.93, 6);
    expect(verdict.p50).toBeCloseTo(0.99, 6);
    expect(verdict.r_s).toBeCloseTo(0.4, 6);
    expect(verdict.r_pop).toBeCloseTo(0.4, 6);
    expect(verdict.difference).toBeCloseTo(0, 6);
    expect(verdict.toleranceBand.lower).toBeLessThan(verdict.r_s as number);
    expect(verdict.toleranceBand.upper).toBeGreaterThan(verdict.r_s as number);
  });

  it('FAILS on the wrong-space fixture (the mismatch floor collapses)', () => {
    const rows = [...Array(50).fill(0.4)];
    const verdict = evaluateV6Prime(sample(rows), {
      requested: 50, population: POPULATION, drift: drift(1),
    });
    expect(verdict.passed).toBe(false);
    expect(verdict.label).toBe('fail');
    expect(verdict.p05).toBeLessThan(V6P_MISMATCH_FLOOR);
    expect(verdict.partA.passed).toBe(false);
  });

  it('FAILS when the median is below 0,90 even if p05 is fine', () => {
    // 30 rows of 0,61 + 20 rows of 0,95 ⇒ p05 = 0,61 (≥ 0,60) but the
    // median = 0,61 (< 0,90) ⇒ part (a) fails on the median alone.
    const rows = [...Array(30).fill(0.61), ...Array(20).fill(0.95)];
    const verdict = evaluateV6Prime(sample(rows), {
      requested: 50, population: POPULATION, drift: drift(0.6),
    });
    expect(verdict.p05).toBeGreaterThanOrEqual(V6P_MISMATCH_FLOOR);
    expect(verdict.p50).toBeLessThan(V6P_MEDIAN_FLOOR);
    expect(verdict.partA.passed).toBe(false);
    expect(verdict.passed).toBe(false);
  });

  it('FAILS when the self-consistency is outside the band', () => {
    const rows = [...Array(30).fill(0.93), ...Array(20).fill(0.99)];
    const verdict = evaluateV6Prime(sample(rows), {
      requested: 50, population: POPULATION, drift: drift(0.05),
    });
    expect(verdict.r_s).toBeCloseTo(0.6, 6);
    expect(verdict.difference).toBeGreaterThan(verdict.toleranceBand.halfWidth);
    expect(verdict.partB.passed).toBe(false);
    expect(verdict.passed).toBe(false);
  });

  it('is "not measured" when the two populations differ (D26)', () => {
    const rows = [...Array(50).fill(0.99)];
    const verdict = evaluateV6Prime(sample(rows), {
      requested: 50, population: POPULATION, drift: drift(0, 2591),
    });
    expect(verdict.populationsMatch).toBe(false);
    expect(verdict.passed).toBeNull();
    expect(verdict.label).toBe('not measured');
  });

  it('publishes the complete contract (the artefact shape of §4.8.3.1)', () => {
    const rows = [...Array(50).fill(0.99)];
    const verdict = evaluateV6Prime(sample(rows), {
      requested: 50, population: POPULATION, drift: drift(0),
    });
    expect(verdict.driftInvariant).toBe(true);
    expect(verdict.criterion).toBe(V6P_CRITERION);
    expect(verdict.criterion).toContain('0,60');
    expect(verdict.criterion).toContain('0,90');
    expect(verdict.scores).toHaveLength(50);
    expect(verdict.population).toEqual({ filter: POPULATION.filter, count: 2010 });
    expect(verdict.driftPopulation).toEqual({ filter: POPULATION.filter, count: 2010 });
    expect(verdict.nBelowRequested).toBe(false);
  });
});

describe('SA4E-467 M9 — a non-finite cosine is NOT comparable (fail-closed)', () => {
  it('counts it in `nonComparable` and folds it into the r_s numerator', () => {
    const rows = [...Array(7).fill(0.99), ...Array(3).fill(Number.NaN)];
    const verdict = evaluateV6Prime(sample(rows), {
      requested: 10, population: POPULATION, drift: drift(0),
    });
    expect(verdict.nonComparable).toBe(3);
    // fail-closed: the 3 non-comparable rows count as failures of the
    // comparison (NOT as "not drifted") ⇒ r_s = 3/10 (not 0).
    expect(verdict.r_s).toBeCloseTo(0.3, 6);
    expect(verdict.partB.passed).toBe(false);
    expect(verdict.passed).toBe(false);
  });

  it('FAILS when EVERY sampled row is non-comparable', () => {
    const rows = Array(5).fill(Number.NaN);
    const verdict = evaluateV6Prime(sample(rows), {
      requested: 5, population: POPULATION, drift: drift(0),
    });
    expect(verdict.nonComparable).toBe(5);
    expect(verdict.passed).toBe(false);
    expect(verdict.label).toBe('fail');
  });
});
