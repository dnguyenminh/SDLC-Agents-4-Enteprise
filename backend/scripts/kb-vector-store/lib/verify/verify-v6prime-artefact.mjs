/**
 * verify-v6prime-artefact.mjs — the published V-6′ block (D33, v3.3).
 *
 * SA4E-467 TDD §4.8.3.1 — the artefact contract. The block MUST be
 * self-contained: a reviewer never has to join the V-10 block to check the
 * floor ⇒ the population's percentiles are copied into it.
 *
 * PURE — no I/O.
 */
import { V6P_CRITERION } from './verify-v6prime-criterion.mjs';
import { V6P_MEDIAN_FLOOR, V6P_MISMATCH_FLOOR, V6P_RELATIVE_FLOOR_MARGIN } from './verify-v6prime-floor.mjs';

/** Round to 6 decimals — the precision of the published percentiles. */
function round6(value) {
  if (value === null || value === undefined) return null;
  return Number(value.toFixed(6));
}

/** The published scores — every sampled row, sorted by `entry_id`. */
function publishScores(rows) {
  return rows
    .map((row) => ({ entry_id: Number(row.entry_id), cosine: row.cosine }))
    .sort((a, b) => a.entry_id - b.entry_id);
}

/**
 * Build the V-6′ block of the verification artefact.
 *
 * `summary` — the sample side · `state` — the population side · `partA` /
 * `partB` — the two evaluated parts · `verdict` — the three-state verdict.
 */
export function buildV6PrimeArtefact(context) {
  const { rows, summary, state, partA, partB, verdict, requested, population, drift } = context;
  return {
    measured: summary.n > 0 && partB.evaluable,
    sampleMeasured: summary.n > 0,
    passed: verdict.passed,
    label: verdict.label,
    reason: verdict.reason,
    n: summary.n,
    requested,
    nBelowRequested: summary.n < requested,
    r_s: partB.r_s,
    r_pop: partB.r_pop,
    difference: partB.difference,
    toleranceBand: partB.band,
    p05: round6(summary.p05),
    p50: round6(summary.p50),
    p05_pop: state.p05Population,
    p50_pop: state.p50Population,
    populationPercentiles: state.percentiles,
    absoluteFloor: V6P_MISMATCH_FLOOR,
    floorMargin: V6P_RELATIVE_FLOOR_MARGIN,
    relativeFloor: state.relativeFloor,
    scores: publishScores(rows),
    nonComparable: summary.nonComparable,
    criterion: V6P_CRITERION,
    driftInvariant: true,
    population: population ? { filter: population.filter, count: population.count } : null,
    driftPopulation: drift ? { filter: drift.filter, count: drift.count } : null,
    populationsMatch: state.populationsMatch,
    partA: {
      ...partA,
      absoluteFloor: V6P_MISMATCH_FLOOR,
      floorMargin: V6P_RELATIVE_FLOOR_MARGIN,
      relativeFloor: state.relativeFloor,
      medianFloor: V6P_MEDIAN_FLOOR,
    },
    partB,
    stratification: 'entry_id ladder — floor(i * N / sampleSize)',
  };
}
