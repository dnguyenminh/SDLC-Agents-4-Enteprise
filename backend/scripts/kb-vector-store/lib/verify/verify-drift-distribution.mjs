/**
 * verify-drift-distribution.mjs — the distribution of the measured cosines.
 *
 * SA4E-467 TDD §4.8.3.1 (D33) — the V-10 loop already computes the cosine of
 * EVERY row of the pinned population and then discards it. This helper turns
 * those values into the population's distribution (p05 / p50 / min / max /
 * mean) so the V-6′ relative floor and the anti-collapse guard are
 * measurable — the cost is 0 (the same run ⇒ no second re-embed).
 *
 * The percentiles use the SHARED `percentile()` helper (PERCENTILE.INC) ⇒ the
 * sample side and the population side use the SAME definition by construction.
 *
 * PURE — no I/O.
 */
import { percentile } from './verify-sampling.mjs';

/** The percentile method of BOTH sides (the PERCENTILE.INC definition). */
export const PERCENTILE_METHOD = 'PERCENTILE.INC';

/** Round to 6 decimals — the precision of the published percentiles. */
function round6(value) {
  if (!Number.isFinite(value)) return null;
  return Number(value.toFixed(6));
}

/**
 * The distribution of the measured cosines.
 *
 * The non-finite values are IGNORED (they are the `nonComparable` rows — they
 * are counted in the drift rate, fail-closed, but they are not a percentile).
 */
export function summariseCosines(values) {
  const finite = (values ?? []).filter((value) => Number.isFinite(value));
  if (finite.length === 0) {
    return { p05: null, p50: null, min: null, max: null, mean: null, count: 0 };
  }
  let sum = 0;
  let min = finite[0];
  let max = finite[0];
  for (const value of finite) {
    sum += value;
    if (value < min) min = value;
    if (value > max) max = value;
  }
  return {
    p05: round6(percentile(finite, 0.05)),
    p50: round6(percentile(finite, 0.5)),
    min: round6(min),
    max: round6(max),
    mean: round6(sum / finite.length),
    count: finite.length,
  };
}
