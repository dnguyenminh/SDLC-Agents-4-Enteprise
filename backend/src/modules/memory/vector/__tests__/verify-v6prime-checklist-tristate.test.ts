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
      requested: 50, population: POPULATION, drift: { filter: POPULATION.filter, count: 2010, driftedRate: 0.4174 },
    });
    expect(verdict.passed).toBeNull();
    expect(checklistPassedState(verdict.passed)).toBeNull();
  });

  it('the row of a failed V-6′ carries `false`', () => {
    const verdict = evaluateV6Prime(
      Array(50).fill(null).map((_, i) => ({ entry_id: i + 1, cosine: 0.4 })),
      { requested: 50, population: POPULATION, drift: { filter: POPULATION.filter, count: 2010, driftedRate: 0 } },
    );
    expect(verdict.passed).toBe(false);
    expect(checklistPassedState(verdict.passed)).toBe(false);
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
