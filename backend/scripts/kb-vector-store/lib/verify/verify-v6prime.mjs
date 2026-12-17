/**
 * verify-v6prime.mjs — the V-6′ criterion (SA4E-467 TDD §4.8.3.1).
 *
 * S-1 / D19 (v3.1) — the v3.0 criterion V-6 ("every sampled row ≥ 0,95")
 * could NEVER pass on its own corpus: the chartered drift is 41,74 % ⇒ a
 * 50-row sample contains ≈17 rows below 0,95. V-6′ replaces it with a
 * DRIFT-INVARIANT gate that keeps a real detection power (a wrong model / a
 * wrong space collapses the whole distribution) and adds a self-consistency
 * test of the drift measurement itself.
 *
 * The three parts (a hard gate = all three must hold):
 *
 *   (a) the MISMATCH FLOOR — `p05(cosine) ≥ 0,60` AND `median(cosine) ≥ 0,90`;
 *   (b) the DRIFT SELF-CONSISTENCY — `|r_s − r_pop| ≤ 0,20 + 1,96·√(r_pop·(1−r_pop)/n)`
 *       where `r_pop` is the V-10 rate measured IN THE SAME RUN over the SAME
 *       population (D26);
 *   (c) V-10 stays REPORTING-ONLY and the hard gates V-5 / V-9 / V-1d / V-2 /
 *       V-11 keep their thresholds and their severity.
 *
 * M8 — an EMPTY sample is `passed: null` + the label "not measured" (never a
 * failure). M9 — a non-finite cosine is NOT comparable ⇒ fail-closed: it
 * counts as a failure of the comparison (never as "not drifted") and it is
 * published in `nonComparable`.
 *
 * PURE — no I/O. The module is unit-tested directly.
 */
import { percentile, toleranceBand } from './verify-sampling.mjs';

/** The mismatch floor of part (a) — the 5th percentile. */
export const V6P_MISMATCH_FLOOR = 0.6;

/** The median floor of part (a). */
export const V6P_MEDIAN_FLOOR = 0.9;

/** The cosine below which a row counts as drifted (the threshold of V-10). */
export const V6P_DRIFT_THRESHOLD = 0.95;

/** The base half-width of the tolerance band of part (b). */
export const V6P_BAND_BASE = 0.2;

/** The z-score of the tolerance band of part (b). */
export const V6P_BAND_Z = 1.96;

/**
 * The published criterion (the artefact contract of §4.8.3.1).
 *
 * It MUST name every threshold and the formula, and it MUST NOT be readable
 * as the withdrawn V-6.
 */
export const V6P_CRITERION = [
  "V-6' (TDD §4.8.3.1) — the drift-invariant replacement of the withdrawn V-6.",
  '(a) mismatch floor: p05(cosine) >= 0,60 AND median(cosine) >= 0,90',
  '(over the id-stratified sample; the percentiles use the linear interpolation of PERCENTILE.INC).',
  '(b) drift self-consistency: |r_s - r_pop| <= 0,20 + 1,96 * sqrt(r_pop * (1 - r_pop) / n)',
  'where n = the rows actually sampled, r_s = the sampled share of cosine < 0,95 and',
  'r_pop = the V-10 driftedRate measured in the SAME run over the SAME population.',
  '(c) V-10 is reporting-only and V-5 / V-9 / V-1d / V-2 / V-11 are unchanged',
  '(same thresholds, same severity). A non-finite cosine is NOT comparable: it is counted',
  'as a failure of the comparison (never as "not drifted") and published in nonComparable.',
].join(' ');

/**
 * Evaluate V-6′.
 *
 * `sample` — the scored rows (`[{ entry_id, cosine }]`; a non-finite cosine is
 * a non-comparable row). `options.population` — the population V-6′ sampled
 * from (`{ filter, count }`). `options.drift` — the V-10 measurement of the
 * SAME run (`{ filter, count, driftedRate }`).
 */
export function evaluateV6Prime(sample, options = {}) {
  const { requested = 50, population = null, drift = null } = options;
  const rows = Array.isArray(sample) ? sample : [];
  const n = rows.length;
  const comparable = rows.filter((row) => Number.isFinite(row?.cosine));
  const nonComparable = n - comparable.length;
  const values = comparable.map((row) => row.cosine);
  const p05 = percentile(values, 0.05);
  const p50 = percentile(values, 0.5);
  const below = comparable.filter((row) => row.cosine < V6P_DRIFT_THRESHOLD).length;
  // M9 — fail-closed: a non-comparable row counts as a failure of the
  // comparison (it is NOT "not drifted").
  const r_s = n > 0 ? Number(((below + nonComparable) / n).toFixed(6)) : null;
  const r_pop = drift && Number.isFinite(drift.driftedRate) ? Number(drift.driftedRate) : null;
  const populationsMatch = Boolean(population && drift
    && population.filter === drift.filter && population.count === drift.count);
  const band = r_pop !== null && n > 0 ? toleranceBand(r_pop, n) : null;
  const partA = p05 !== null && p50 !== null
    && p05 >= V6P_MISMATCH_FLOOR && p50 >= V6P_MEDIAN_FLOOR;
  const partBEvaluable = r_pop !== null && n > 0 && populationsMatch;
  const difference = r_s !== null && r_pop !== null
    ? Number(Math.abs(r_s - r_pop).toFixed(6)) : null;
  const partB = partBEvaluable && band !== null
    ? difference <= band.halfWidth : false;

  const { passed, label, reason } = decideVerdict(n, comparable.length, partA, partBEvaluable, partB);
  return {
    measured: n > 0 && partBEvaluable,
    sampleMeasured: n > 0,
    passed,
    label,
    reason,
    n,
    requested,
    nBelowRequested: n < requested,
    r_s,
    r_pop,
    difference,
    toleranceBand: band,
    p05: p05 === null ? null : Number(p05.toFixed(6)),
    p50: p50 === null ? null : Number(p50.toFixed(6)),
    scores: rows
      .map((row) => ({ entry_id: Number(row.entry_id), cosine: row.cosine }))
      .sort((a, b) => a.entry_id - b.entry_id),
    nonComparable,
    criterion: V6P_CRITERION,
    driftInvariant: true,
    population: population ? { filter: population.filter, count: population.count } : null,
    driftPopulation: drift ? { filter: drift.filter, count: drift.count } : null,
    populationsMatch,
    partA: { p05, p50, passed: partA },
    partB: { r_s, r_pop, band, difference, evaluable: partBEvaluable, passed: partB },
    stratification: 'entry_id ladder — floor(i * N / sampleSize)',
  };
}

/**
 * The verdict of V-6′.
 *
 * - an empty sample ⇒ `passed: null` + "not measured" (M8) — NOT a failure;
 * - a non-empty sample whose rows are ALL non-comparable ⇒ FAIL (fail-closed);
 * - part (a) fails ⇒ FAIL (a wrong space is detected even without the drift);
 * - part (b) cannot be evaluated (no same-run `r_pop`, or the two populations
 *   differ — D26) ⇒ `passed: null` + "not measured";
 * - otherwise ⇒ the conjunction of (a) and (b).
 */
function decideVerdict(n, comparableCount, partA, partBEvaluable, partB) {
  if (n === 0) {
    return { passed: null, label: 'not measured', reason: 'the sample is empty — nothing was measured' };
  }
  if (comparableCount === 0) {
    return {
      passed: false,
      label: 'fail',
      reason: 'every sampled row was non-comparable (a non-finite cosine) — fail-closed',
    };
  }
  if (!partA) {
    return {
      passed: false,
      label: 'fail',
      reason: 'the mismatch floor failed (p05 < 0,60 or median < 0,90) — a wrong model / a wrong space',
    };
  }
  if (!partBEvaluable) {
    return {
      passed: null,
      label: 'not measured',
      reason: 'the drift self-consistency is not evaluable — r_pop was not measured in the same run '
        + 'over the same population (D26)',
    };
  }
  return partB
    ? { passed: true, label: 'pass', reason: null }
    : {
      passed: false,
      label: 'fail',
      reason: 'the drift self-consistency failed — |r_s - r_pop| is outside the tolerance band',
    };
}
