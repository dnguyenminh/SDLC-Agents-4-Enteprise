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
 * PURE — no I/O (the embedder is injected by the caller).
 */
import { buildEmbeddingText } from '../../../../src/modules/memory/vector/provenance.ts';
import { cosine, parsePgVector } from './verify-checks.mjs';
import { PERCENTILE_METHOD } from './verify-drift-distribution.mjs';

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
