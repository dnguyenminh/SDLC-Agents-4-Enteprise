/**
 * verify-drift-measure.mjs — the population scoring + the published drift
 * distribution (SA4E-467 D33, v3.3).
 *
 * D33 (v3.3) — the V-10 loop ALREADY computes the cosine of EVERY row of the
 * pinned population; the values are now COLLECTED and published as the
 * population's distribution (p05 / p50 / min / max / mean — the shared
 * PERCENTILE.INC helper) ⇒ the V-6′ relative floor and the anti-collapse
 * guard are measurable in the SAME run (the cost is 0 — no second re-embed).
 *
 * F-8 — a non-comparable row (a NaN cosine) is in the NUMERATOR of the rate
 * (it is a failure of the comparison, not "not drifted") ⇒ the rate is never
 * optimistic. With `nonComparable = 0` (the measured UAT population) the rate
 * is UNCHANGED (AC-A.1c = 839 / 2.010 = 41,74 %).
 *
 * C-1 (D41) — V-11 (TDD §4.8.3): `population` is the ROW COUNT (a NUMBER).
 * The D33 batch published it as an OBJECT (`{ filter, count }`) ⇒ the public
 * API (`legacyTextDrift.population`) changed shape ⇒ a contract break. The
 * filter literal is published ADDITIVELY as `populationFilter` ⇒ a reader can
 * still tell WHICH population the number describes. Every field of the v3.1
 * contract is KEPT (the fix is additive, never a rename).
 *
 * PURE — no I/O (the embedder is injected by the caller).
 */
import { buildEmbeddingText } from '../../../../src/modules/memory/vector/provenance.ts';
import { cosine, parsePgVector } from './verify-checks.mjs';
import { PERCENTILE_METHOD } from './verify-drift-distribution.mjs';

/** The provenance source of the pinned population (V-11 / D26). */
export const DRIFT_POPULATION_SOURCE = 'legacy_bytea_converted';

/** The published descriptor of the pinned population (both denominators). */
export const DRIFT_POPULATION_FILTER =
  'provenance_source = legacy_bytea_converted AND embedding IS NOT NULL AND needs_reindex = false';

/**
 * The published population descriptor of the drift block (V-11).
 *
 * `population` is the ROW COUNT — a NUMBER, the contract of §4.8.3.1 ("the
 * artefact MUST publish `populationSource` … next to `population` (the row
 * count)"). The API serves the block verbatim ⇒ a reader can assert
 * `population > 0`. The filter literal is published ADDITIVELY next to it
 * (`populationFilter`) ⇒ a reader can always tell WHICH population the
 * number describes.
 */
export function publishDriftPopulation(rowCount) {
  return {
    population: rowCount,
    populationRows: rowCount,
    populationFilter: DRIFT_POPULATION_FILTER,
    populationSource: DRIFT_POPULATION_SOURCE,
  };
}

/** Score every row of the pinned population (the cosines + the two counts). */
export async function scorePopulation(rows, embedder) {
  const cosines = [];
  let drifted = 0;
  let nonComparable = 0;
  for (const row of rows.rows) {
    const fresh = await embedder(buildEmbeddingText(row.summary, row.content));
    const stored = parsePgVector(row.embedding);
    const value = cosine(stored, fresh);
    cosines.push(value);
    // M9 — a non-finite cosine is NOT comparable ⇒ fail-closed.
    if (!Number.isFinite(value)) { nonComparable += 1; continue; }
    if (value < 0.95) drifted += 1;
  }
  return { cosines, drifted, nonComparable };
}

/** The published V-10 counts + the rate (F-8 — fail-closed). */
export function publishDriftCounts(scored, rowCount) {
  return {
    drifted: scored.drifted,
    driftedRate: rowCount ? Number(((scored.drifted + scored.nonComparable) / rowCount).toFixed(4)) : null,
    nonComparable: scored.nonComparable,
  };
}

/** The published distribution (D33) — the percentiles of the SAME run. */
export function publishDistribution(distribution, rowCount) {
  return {
    p05: distribution.p05,
    p50: distribution.p50,
    min: distribution.min,
    max: distribution.max,
    mean: distribution.mean,
    percentileMethod: PERCENTILE_METHOD,
    reembeddedRows: rowCount,
    percentilesMeasured: true,
  };
}
