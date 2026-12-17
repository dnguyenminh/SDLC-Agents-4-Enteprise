/**
 * verify-v6prime.mjs — the V-6′ criterion (SA4E-467 TDD §4.8.3.1, v3.3).
 *
 * D33 (v3.3) — the mismatch floor of part (a) is now RELATIVE + ABSOLUTE:
 * `p05_s >= max(0,30 ; p05_pop - 0,10)`. The absolute term 0,30 is the
 * anti-collapse anchor (calibrated on the measured p05_pop = 0,362802); the
 * relative term is a companion only (it is vacuous against a wrong space).
 * Part (b) keeps the v3.1 tolerance band and gains the anti-collapse guard
 * `p50_pop >= 0,90` — the guard is what makes the double detection real
 * (under a wrong space `r_s` and `r_pop` collapse TOGETHER ⇒ the band alone
 * can never catch it).
 *
 * The three parts (a hard gate = all three must hold): (a) the mismatch floor
 * `p05(cosine) >= max(0,30 ; p05_pop - 0,10)` AND `median(cosine) >= 0,90`;
 * (b) the drift self-consistency `|r_s − r_pop| <= 0,20 + 1,96·√(r_pop·(1−r_pop)/n)`
 * AND the anti-collapse guard `p50_pop >= 0,90`; (c) V-10 stays REPORTING-ONLY
 * and the hard gates V-5 / V-9 / V-1d / V-2 / V-11 keep their thresholds.
 *
 * M8 — an EMPTY sample is `passed: null` + the label "not measured" (never a
 * failure). M9 — a non-finite cosine is NOT comparable ⇒ fail-closed.
 *
 * PURE — no I/O. The module is unit-tested directly.
 */
import { percentile, toleranceBand } from './verify-sampling.mjs';
import { V6P_CRITERION } from './verify-v6prime-criterion.mjs';
import { buildV6PrimeArtefact } from './verify-v6prime-artefact.mjs';
import {
  buildPopulationPercentiles,
  relativeFloorOf,
  V6P_MEDIAN_FLOOR,
  V6P_MISMATCH_FLOOR,
  V6P_RELATIVE_FLOOR_MARGIN,
} from './verify-v6prime-floor.mjs';

export { V6P_CRITERION };
export { V6P_MEDIAN_FLOOR, V6P_MISMATCH_FLOOR, V6P_RELATIVE_FLOOR_MARGIN };

/** The cosine below which a row counts as drifted (the threshold of V-10). */
export const V6P_DRIFT_THRESHOLD = 0.95;

/** The base half-width of the tolerance band of part (b). */
export const V6P_BAND_BASE = 0.2;

/** The z-score of the tolerance band of part (b). */
export const V6P_BAND_Z = 1.96;

/** D33-5 — the population side is not measurable ⇒ "not measured", never a failure. */
const POPULATION_NOT_EVALUABLE = 'the criterion is not evaluable — the population percentiles are missing or the two populations differ (D26)';

/** D33 — part (a) failed. */
const MISMATCH_FLOOR_FAILED = 'the mismatch floor failed (p05 < max(0,30 ; p05_pop - 0,10) or median < 0,90) — a wrong model / a wrong space';

/** D33 — part (b), the tolerance band failed. */
const BAND_FAILED = 'the drift self-consistency failed — |r_s - r_pop| is outside the tolerance band';

/** D33 — part (b), the anti-collapse guard failed. */
const GUARD_FAILED = 'the drift self-consistency failed — the population median p50_pop < 0,90 (a collapsed population: a wrong model / a wrong space)';

/** The `r_pop` of the same run was not measured (the v3.1 branch — unchanged). */
const R_POP_NOT_MEASURED = 'the drift self-consistency is not evaluable — r_pop was not measured in the same run over the same population (D26)';

/** The summary of the sampled rows (the sample side of the criterion). */
function summariseSample(rows) {
  const comparable = rows.filter((row) => Number.isFinite(row?.cosine));
  const values = comparable.map((row) => row.cosine);
  return {
    n: rows.length,
    comparable: comparable.length,
    nonComparable: rows.length - comparable.length,
    p05: percentile(values, 0.05),
    p50: percentile(values, 0.5),
    below: comparable.filter((row) => row.cosine < V6P_DRIFT_THRESHOLD).length,
  };
}

/** The drift rate of the sample (M9 — fail-closed). */
function sampleDriftRate(summary) {
  if (summary.n === 0) return null;
  return Number(((summary.below + summary.nonComparable) / summary.n).toFixed(6));
}

/** The population side of the criterion (D26 — the pin + the D33 percentiles). */
function readPopulationState(population, drift, n) {
  const r_pop = drift && Number.isFinite(drift.driftedRate) ? Number(drift.driftedRate) : null;
  const populationsMatch = Boolean(population && drift
    && population.filter === drift.filter && population.count === drift.count);
  const percentiles = buildPopulationPercentiles(drift);
  const p05Population = percentiles ? percentiles.p05 : null;
  const p50Population = percentiles ? percentiles.p50 : null;
  const relativeFloor = relativeFloorOf(p05Population, V6P_MISMATCH_FLOOR, V6P_RELATIVE_FLOOR_MARGIN);
  return {
    r_pop,
    populationsMatch,
    percentiles,
    p05Population,
    p50Population,
    relativeFloor,
    band: r_pop !== null && n > 0 ? toleranceBand(r_pop, n) : null,
    populationMeasurable: populationsMatch && relativeFloor !== null && p50Population !== null,
  };
}

/** Part (a) — the mismatch floor (the absolute anchor + the relative companion). */
function evaluatePartA(summary, state) {
  const absolutePassed = summary.p05 !== null && summary.p05 >= V6P_MISMATCH_FLOOR;
  const relativePassed = summary.p05 !== null && state.p05Population !== null
    && summary.p05 >= state.p05Population - V6P_RELATIVE_FLOOR_MARGIN;
  const medianPassed = summary.p50 !== null && summary.p50 >= V6P_MEDIAN_FLOOR;
  return {
    p05: summary.p05,
    p50: summary.p50,
    absolutePassed,
    relativePassed,
    medianPassed,
    passed: summary.p05 !== null && state.relativeFloor !== null
      && summary.p05 >= state.relativeFloor && medianPassed,
  };
}

/** Part (b) — the drift self-consistency + the anti-collapse guard. */
function evaluatePartB(summary, state) {
  const r_s = sampleDriftRate(summary);
  const difference = r_s !== null && state.r_pop !== null
    ? Number(Math.abs(r_s - state.r_pop).toFixed(6)) : null;
  const evaluable = state.r_pop !== null && summary.n > 0 && state.populationMeasurable;
  const bandPassed = evaluable && state.band !== null && difference !== null
    && difference <= state.band.halfWidth;
  const antiCollapsePassed = state.p50Population !== null
    && state.p50Population >= V6P_MEDIAN_FLOOR;
  return {
    r_s,
    r_pop: state.r_pop,
    band: state.band,
    difference,
    evaluable,
    bandPassed,
    antiCollapseMedian: state.p50Population,
    antiCollapsePassed,
    passed: bandPassed && antiCollapsePassed,
  };
}

/** The verdict of V-6′ (the three states — M8 / F-9). */
function decideVerdict(summary, state, partA, partB) {
  if (summary.n === 0) {
    return { passed: null, label: 'not measured', reason: 'the sample is empty — nothing was measured' };
  }
  if (summary.comparable === 0) {
    return {
      passed: false,
      label: 'fail',
      reason: 'every sampled row was non-comparable (a non-finite cosine) — fail-closed',
    };
  }
  // D33-5 — the population side is checked BEFORE the part (a) verdict: a
  // comparison against another population is NOT measurable (D26).
  if (!state.populationMeasurable) {
    return { passed: null, label: 'not measured', reason: POPULATION_NOT_EVALUABLE };
  }
  if (!partA.passed) {
    return { passed: false, label: 'fail', reason: MISMATCH_FLOOR_FAILED };
  }
  if (!partB.evaluable) {
    return { passed: null, label: 'not measured', reason: R_POP_NOT_MEASURED };
  }
  if (!partB.bandPassed) {
    return { passed: false, label: 'fail', reason: BAND_FAILED };
  }
  if (!partB.antiCollapsePassed) {
    return { passed: false, label: 'fail', reason: GUARD_FAILED };
  }
  return { passed: true, label: 'pass', reason: null };
}

/**
 * Evaluate V-6′.
 *
 * `sample` — the scored rows (`[{ entry_id, cosine }]`; a non-finite cosine is
 * a non-comparable row). `options.population` — the population V-6′ sampled
 * from (`{ filter, count }`). `options.drift` — the V-10 measurement of the
 * SAME run (`{ filter, count, driftedRate, p05, p50 }`).
 */
export function evaluateV6Prime(sample, options = {}) {
  const { requested = 50, population = null, drift = null } = options;
  const rows = Array.isArray(sample) ? sample : [];
  const summary = summariseSample(rows);
  const state = readPopulationState(population, drift, summary.n);
  const partA = evaluatePartA(summary, state);
  const partB = evaluatePartB(summary, state);
  const verdict = decideVerdict(summary, state, partA, partB);
  return buildV6PrimeArtefact({
    rows, summary, state, partA, partB, verdict, requested, population, drift,
  });
}
