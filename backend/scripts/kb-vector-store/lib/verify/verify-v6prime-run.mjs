/**
 * verify-v6prime-run.mjs — the V-6′ evaluation inside the verification run.
 *
 * SA4E-467 TDD §4.8.3.1 (D33) — the V-6′ verdict is computed in the SAME run
 * as the V-10 measurement: part (b) needs `r_pop` AND the population
 * percentiles of the SAME pinned population (D26 / D33) ⇒ the drift option of
 * the verdict carries the percentiles that `measureDrift` published.
 *
 * C-1 (D41) — V-11 (TDD §4.8.3): the drift block publishes `population` as
 * the ROW COUNT (a NUMBER) ⇒ the option reads the filter + the count
 * ROBUSTLY: the current shape (`populationFilter` + `populationRows` + a
 * numeric `population`) AND the legacy object shape (`population{filter,
 * count}`) ⇒ the published V-6′ block is unchanged either way.
 *
 * The helper is PURE (the sample + the drift measurement in ⇒ the verdict out).
 */
import { evaluateV6Prime } from './verify-v6prime.mjs';

/** The filter literal of the drift population (robust over both shapes). */
function filterOf(drift) {
  return drift.populationFilter ?? drift.population?.filter ?? '';
}

/** The row count of the drift population (robust over both shapes). */
function countOf(drift) {
  if (Number.isFinite(drift.populationRows)) return drift.populationRows;
  if (Number.isFinite(drift.population)) return drift.population;
  return drift.population?.count ?? null;
}

/**
 * The drift option of V-6′ — the population percentiles of the SAME run.
 *
 * D33-7 — the option is a SUPERSET of the v3.1 contract (the filter, the count
 * and the rate) plus the distribution (p05 / p50 / min / max / mean + the
 * percentile method) ⇒ the published block is self-contained.
 */
export function driftOption(drift) {
  if (!drift?.measured) return null;
  return {
    filter: filterOf(drift),
    count: countOf(drift),
    driftedRate: drift.driftedRate,
    p05: drift.p05, p50: drift.p50, min: drift.min, max: drift.max,
    mean: drift.mean, percentileMethod: drift.percentileMethod,
  };
}

/** The V-6′ verdict of the SAME run (the re-embed sample + the drift). */
export function evaluateV6PrimeInRun(reembed, drift) {
  return evaluateV6Prime(reembed.scores ?? [], {
    requested: reembed.requested,
    population: reembed.population,
    drift: driftOption(drift),
  });
}
