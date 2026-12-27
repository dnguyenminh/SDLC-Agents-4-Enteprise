/**
 * F-9 — the V-6′ checklist row carries a REAL "not measured" state.
 *
 * SA4E-467 batch 5 (TA review of batch 4, finding F-9). The checklist row
 * used `v6prime.passed !== false` ⇒ an unevaluable V-6′ (an empty sample or
 * an unevaluable part (b)) was published as `passed: true` ⇒ a reader could
 * mistake "not measured" for a PASS. The `passed: null` contract of the
 * ARTEFACT only held at the artefact level.
 *
 * The fix: the checklist row carries the SAME three states as the verdict
 * (`true` / `false` / `null`) ⇒ `null` is NOT a pass and NOT a failure (M8).
 *
 * D33-10 (v3.3) — the "not measured" state now ALSO covers the population
 * side: the two populations differ (D26) OR the population percentiles are
 * missing ⇒ `passed: null` ⇒ the row lands in `notMeasured[]` and NEVER in
 * `failed[]` (F-9 / F-10 unchanged).
 */
import { describe, it, expect } from 'vitest';
import {
  checklistPassedState,
  failedCheckIds,
} from '../../../../../scripts/kb-vector-store/lib/verify/verify-checks.mjs';
import { evaluateV6Prime } from '../../../../../scripts/kb-vector-store/lib/verify/verify-v6prime.mjs';

const POPULATION = {
  filter: 'provenance_source = legacy_bytea_converted AND embedding IS NOT NULL AND needs_reindex = false',
  count: 2010,
};

/** The drift measurement of the SAME run over the SAME population. */
function drift(driftedRate: number, count = 2010, percentiles: Record<string, number> = {}) {
  return {
    filter: POPULATION.filter, count, driftedRate,
    p05: 0.362802, p50: 0.994678, ...percentiles,
  };
}

/** A sample of `n` rows with the given cosine. */
function sample(cosines: number[]) {
  return cosines.map((cosine, index) => ({ entry_id: index + 1, cosine }));
}

describe('SA4E-467 F-9 — the tri-state of a checklist row', () => {
  it('a PASS stays `true`', () => {
    expect(checklistPassedState(true)).toBe(true);
  });

  it('a FAIL stays `false`', () => {
    expect(checklistPassedState(false)).toBe(false);
  });

  it('"not measured" is `null` (NEVER `true` and NEVER `false`)', () => {
    expect(checklistPassedState(null)).toBeNull();
    expect(checklistPassedState(undefined)).toBeNull();
  });

  it('the row of an unevaluable V-6′ carries `null`', () => {
    const verdict = evaluateV6Prime([], {
      requested: 50, population: POPULATION, drift: drift(0.4174),
    });
    expect(verdict.passed).toBeNull();
    expect(checklistPassedState(verdict.passed)).toBeNull();
  });

  it('the row of a failed V-6′ carries `false`', () => {
    // The population percentiles ARE measured ⇒ the criterion is evaluable
    // ⇒ the wrong-space sample fails part (a) ⇒ `false` (never `null`).
    const verdict = evaluateV6Prime(sample(Array(50).fill(0.4)), {
      requested: 50, population: POPULATION, drift: drift(0),
    });
    expect(verdict.passed).toBe(false);
    expect(checklistPassedState(verdict.passed)).toBe(false);
  });
});

describe('SA4E-467 D33-10 — the population side is "not measured", never a failure', () => {
  it('the population percentiles are missing ⇒ `passed: null`', () => {
    const verdict = evaluateV6Prime(sample(Array(50).fill(0.99)), {
      requested: 50,
      population: POPULATION,
      drift: { filter: POPULATION.filter, count: 2010, driftedRate: 0.4174 },
    });
    expect(verdict.passed).toBeNull();
    expect(verdict.label).toBe('not measured');
    expect(verdict.relativeFloor).toBeNull();
    expect(verdict.reason).toContain('not evaluable');
  });

  it('the two populations differ (D26) ⇒ `passed: null`', () => {
    const verdict = evaluateV6Prime(sample(Array(50).fill(0.99)), {
      requested: 50, population: POPULATION, drift: drift(0.4174, 2591),
    });
    expect(verdict.populationsMatch).toBe(false);
    expect(verdict.passed).toBeNull();
    expect(verdict.label).toBe('not measured');
  });

  it('the "not measured" row lands in `notMeasured[]` and NEVER in `failed[]`', () => {
    const verdict = evaluateV6Prime(sample(Array(50).fill(0.99)), {
      requested: 50,
      population: POPULATION,
      drift: { filter: POPULATION.filter, count: 2010, driftedRate: 0.4174 },
    });
    const checks = [{ id: 'V-1', passed: true }, { id: 'V-6-prime', passed: verdict.passed }];
    expect(failedCheckIds(checks)).toEqual([]);
    expect(checks.filter((c) => c.passed === null).map((c) => c.id)).toEqual(['V-6-prime']);
  });
});

describe('SA4E-467 F-9 — a "not measured" row is NOT a failure', () => {
  it('only an EXPLICIT `false` lands in the failed list', () => {
    const checks = [
      { id: 'V-1', passed: true },
      { id: 'V-6-prime', passed: null },
      { id: 'V-2', passed: false },
    ];
    expect(failedCheckIds(checks)).toEqual(['V-2']);
  });

  it('the "not measured" row is published in `notMeasured[]` (unchanged)', () => {
    const checks = [{ id: 'V-6-prime', passed: null }];
    const notMeasured = checks.filter((c) => c.passed === null).map((c) => c.id);
    expect(notMeasured).toEqual(['V-6-prime']);
    expect(failedCheckIds(checks)).toEqual([]);
  });
});
