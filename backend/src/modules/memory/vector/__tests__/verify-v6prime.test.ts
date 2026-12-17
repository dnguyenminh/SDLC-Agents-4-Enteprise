/**
 * The V-6′ criterion — SA4E-467 unit tests (TDD §4.8.3.1, v3.3).
 *
 * D33 (v3.3) — the mismatch floor of part (a) is `p05 >= max(0,30 ; p05_pop
 * - 0,10)` (the absolute anti-collapse anchor + the drift-invariant relative
 * companion) and part (b) gains the anti-collapse guard `p50_pop >= 0,90`.
 * The drift fixture mirrors the MEASURED distribution ⇒ PASS; the wrong-space
 * fixture (every cosine ≈ 0,20) ⇒ FAIL on BOTH parts. M8 — an empty sample is
 * `passed: null`; M9 — a non-finite cosine is NOT comparable ⇒ fail-closed.
 */
import { describe, it, expect } from 'vitest';
import { percentile, toleranceBand } from '../../../../../scripts/kb-vector-store/lib/verify/verify-sampling.mjs';
import {
  evaluateV6Prime, V6P_CRITERION, V6P_MEDIAN_FLOOR, V6P_MISMATCH_FLOOR, V6P_RELATIVE_FLOOR_MARGIN,
} from '../../../../../scripts/kb-vector-store/lib/verify/verify-v6prime.mjs';

const POPULATION = { filter: 'provenance_source = legacy_bytea_converted AND embedding IS NOT NULL AND needs_reindex = false', count: 2010 };

/** A sample of `n` rows with the given cosine. */
function sample(cosines: number[]) {
  return cosines.map((cosine, index) => ({ entry_id: index + 1, cosine }));
}

/** The drift measurement of the SAME run over the SAME population. The percentiles
 * default to the MEASURED population (UAT 2026-12-17): p05 = 0,362802, p50 = 0,994678.
 * D33-5 — a drift block WITHOUT the percentiles is NOT measurable ⇒ `passed: null`. */
function drift(driftedRate: number, count = 2010, percentiles: Record<string, number> = {}) {
  return {
    filter: POPULATION.filter, count, driftedRate,
    p05: 0.362802, p50: 0.994678, min: -0.05199405, max: 0.99999999,
    mean: 0.8, percentileMethod: 'PERCENTILE.INC', ...percentiles,
  };
}

/** The MEASURED id-stratified ladder sample of 50 rows (UAT 2026-12-17): 17 rows < 0,95 (r_s = 0,34), p05 = 0,543728, p50 = 0,994488. */
function measuredDriftRows(): number[] {
  return [0.23130921, 0.36995239, 0.40, 0.719396,
    ...Array(13).fill(0.85), ...Array(7).fill(0.99), ...Array(26).fill(0.994488)];
}

describe('SA4E-467 V-6′ — the shared helpers (PERCENTILE.INC + the tolerance band)', () => {
  it('interpolates between the two neighbours (and ignores the non-finite)', () => {
    expect(percentile([1, 2, 3, 4], 0.5)).toBeCloseTo(2.5, 10);
    expect(percentile([1, 2, 3, 4], 0.05)).toBeCloseTo(1.15, 10);
    expect(percentile([1, 2, 3, 4], 0)).toBe(1);
    expect(percentile([1, 2, 3, 4], 1)).toBe(4);
    expect(percentile([1, Number.NaN, 3], 0.5)).toBeCloseTo(2, 10);
    expect(percentile([], 0.5)).toBeNull();
    expect(percentile([Number.NaN], 0.5)).toBeNull();
  });

  it('computes 0,20 + 1,96 · √(r·(1−r)/n) and publishes BOTH ends', () => {
    const band = toleranceBand(0.5, 100);
    expect(band.halfWidth).toBeCloseTo(0.2 + 1.96 * Math.sqrt(0.25 / 100), 6);
    expect(band.lower).toBeCloseTo(0.5 - band.halfWidth, 6);
    expect(band.upper).toBeCloseTo(0.5 + band.halfWidth, 6);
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

describe('SA4E-467 D33 — the drift fixture mirrors the MEASURED distribution', () => {
  it('PASSES on the drift fixture (the drift does NOT block the measurement)', () => {
    const verdict = evaluateV6Prime(sample(measuredDriftRows()), {
      requested: 50, population: POPULATION, drift: drift(0.4174),
    });
    expect(verdict.passed).toBe(true);
    expect(verdict.p05).toBeCloseTo(0.543728, 6);
    expect(verdict.p50).toBeCloseTo(0.994488, 6);
    expect(verdict.r_s).toBeCloseTo(0.34, 6);
    expect(verdict.r_pop).toBeCloseTo(0.4174, 6);
    expect(verdict.difference).toBeCloseTo(0.0774, 6);
    expect(verdict.toleranceBand.halfWidth).toBeCloseTo(0.336689, 6);
  });

  it('publishes the new fields (the floors + the population percentiles)', () => {
    const verdict = evaluateV6Prime(sample(measuredDriftRows()), {
      requested: 50, population: POPULATION, drift: drift(0.4174),
    });
    expect(verdict.p05_pop).toBeCloseTo(0.362802, 6);
    expect(verdict.p50_pop).toBeCloseTo(0.994678, 6);
    expect(verdict.absoluteFloor).toBe(V6P_MISMATCH_FLOOR);
    expect(verdict.floorMargin).toBe(V6P_RELATIVE_FLOOR_MARGIN);
    expect(verdict.relativeFloor).toBeCloseTo(0.30, 6);
    expect(verdict.populationPercentiles.p05).toBeCloseTo(0.362802, 6);
    expect(verdict.populationPercentiles.method).toBe('PERCENTILE.INC');
    expect(verdict.partA.absolutePassed).toBe(true);
    expect(verdict.partA.relativePassed).toBe(true);
    expect(verdict.partB.antiCollapseMedian).toBeCloseTo(0.994678, 6);
    expect(verdict.partB.antiCollapsePassed).toBe(true);
    expect(verdict.population).toEqual({ filter: POPULATION.filter, count: 2010 });
  });

  it('publishes the new criterion (the contract of §4.8.3.1)', () => {
    const verdict = evaluateV6Prime(sample(measuredDriftRows()), {
      requested: 50, population: POPULATION, drift: drift(0.4174),
    });
    expect(verdict.criterion).toBe(V6P_CRITERION);
    expect(verdict.criterion).toContain('0,30');
    expect(verdict.criterion).toContain('0,10');
    expect(verdict.criterion).toContain('0,90');
    expect(verdict.criterion).toContain('0,95');
    expect(verdict.criterion).toContain('1,96');
    expect(verdict.criterion).not.toContain('0,60');
  });
});

describe('SA4E-467 D33 — the wrong-space fixture FAILS on BOTH parts', () => {
  it('fails part (a) (the absolute floor) AND part (b) (the anti-collapse guard)', () => {
    const wrongSpace = drift(1, 2010, { p05: 0.20, p50: 0.20, min: 0.20, max: 0.20 });
    const verdict = evaluateV6Prime(sample(Array(50).fill(0.20)), { requested: 50, population: POPULATION, drift: wrongSpace });
    expect(verdict.passed).toBe(false);
    expect(verdict.label).toBe('fail');
    // (a) — the absolute anti-collapse floor (0,20 < 0,30).
    expect(verdict.partA.absolutePassed).toBe(false);
    expect(verdict.partA.passed).toBe(false);
    // The relative term alone is VACUOUS (0,20 >= 0,20 - 0,10) ⇒ it never
    // carries the verdict.
    expect(verdict.partA.relativePassed).toBe(true);
    // (b) — the band passes (r_s and r_pop collapse TOGETHER) but the guard
    // fails (p50_pop = 0,20 < 0,90).
    expect(verdict.partB.bandPassed).toBe(true);
    expect(verdict.partB.antiCollapsePassed).toBe(false);
    expect(verdict.partB.passed).toBe(false);
    expect(verdict.reason).toContain('the mismatch floor failed');
  });

  it('names the anti-collapse guard when part (a) holds and the population collapsed', () => {
    const collapsed = drift(0.4174, 2010, { p50: 0.20 });
    const verdict = evaluateV6Prime(sample(measuredDriftRows()), { requested: 50, population: POPULATION, drift: collapsed });
    expect(verdict.partA.passed).toBe(true);
    expect(verdict.partB.antiCollapsePassed).toBe(false);
    expect(verdict.passed).toBe(false);
    expect(verdict.reason).toContain('the population median p50_pop < 0,90');
  });
});

describe('SA4E-467 V-6′ — the drift-invariant verdict', () => {
  it('FAILS when the median is below 0,90 even if p05 is fine', () => {
    // 30 rows of 0,61 + 20 rows of 0,95 ⇒ p05 = 0,61 (≥ 0,30) but the
    // median = 0,61 (< 0,90) ⇒ part (a) fails on the median alone.
    const rows = [...Array(30).fill(0.61), ...Array(20).fill(0.95)];
    const verdict = evaluateV6Prime(sample(rows), { requested: 50, population: POPULATION, drift: drift(0.6) });
    expect(verdict.p05).toBeGreaterThanOrEqual(V6P_MISMATCH_FLOOR);
    expect(verdict.p50).toBeLessThan(V6P_MEDIAN_FLOOR);
    expect(verdict.partA.passed).toBe(false);
    expect(verdict.passed).toBe(false);
  });

  it('FAILS when the self-consistency is outside the band', () => {
    const rows = [...Array(30).fill(0.93), ...Array(20).fill(0.99)];
    const verdict = evaluateV6Prime(sample(rows), { requested: 50, population: POPULATION, drift: drift(0.05) });
    expect(verdict.r_s).toBeCloseTo(0.6, 6);
    expect(verdict.difference).toBeGreaterThan(verdict.toleranceBand.halfWidth);
    expect(verdict.partB.passed).toBe(false);
    expect(verdict.passed).toBe(false);
  });

  it('is "not measured" when the two populations differ (D26)', () => {
    const verdict = evaluateV6Prime(sample(Array(50).fill(0.99)), {
      requested: 50, population: POPULATION, drift: drift(0, 2591),
    });
    expect(verdict.populationsMatch).toBe(false);
    expect(verdict.passed).toBeNull();
    expect(verdict.label).toBe('not measured');
  });
});

describe('SA4E-467 M9 — a non-finite cosine is NOT comparable (fail-closed)', () => {
  it('counts it in `nonComparable`, folds it into the r_s numerator and fails', () => {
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
    const all = evaluateV6Prime(sample(Array(5).fill(Number.NaN)), { requested: 5, population: POPULATION, drift: drift(0) });
    expect(all.nonComparable).toBe(5);
    expect(all.passed).toBe(false);
    expect(all.label).toBe('fail');
  });
});
