/**
 * verify-v6prime-floor.mjs — the mismatch floor of V-6′ part (a) (D33, v3.3).
 *
 * SA4E-467 TDD §4.8.3.1. The floor applied to the SAMPLE's 5th percentile is
 *
 *   `relativeFloor = max(absoluteFloor ; p05_population - floorMargin)`
 *
 * The `max` is MANDATORY: a `min` would let the population's own level
 * RELAX the floor ⇒ a wrong space (both sides collapse to ≈ 0,20) would
 * relax it to ≈ 0,10 and PASS ⇒ a vacuous criterion (§14.1 R-21).
 *
 * PURE — no I/O. The module is unit-tested directly.
 */

/** The percentile method of BOTH sides (the PERCENTILE.INC definition). */
export const PERCENTILE_METHOD = 'PERCENTILE.INC';

/** The absolute anti-collapse floor of part (a) — the 5th percentile. */
export const V6P_MISMATCH_FLOOR = 0.30;

/** The relative floor's margin — `p05_population - 0,10`. */
export const V6P_RELATIVE_FLOOR_MARGIN = 0.1;

/** The median floor of part (a) — and of the anti-collapse guard of (b). */
export const V6P_MEDIAN_FLOOR = 0.9;

/**
 * The floor actually applied to the sample's 5th percentile.
 *
 * `null` when the population's 5th percentile was NOT measured ⇒ the caller
 * MUST NOT evaluate the criterion (D33-5 — "not measured", never a failure).
 */
export function relativeFloorOf(p05Population, absoluteFloor, floorMargin) {
  if (!Number.isFinite(p05Population)) return null;
  return Math.max(absoluteFloor, p05Population - floorMargin);
}

/**
 * The population's distribution, copied into the V-6′ block.
 *
 * The block MUST be self-contained (the artefact contract of §4.8.3.1): a
 * reviewer never has to join the V-10 block to check the floor. `null` when
 * the population percentiles were NOT measured (D33-5).
 */
export function buildPopulationPercentiles(drift) {
  if (!drift) return null;
  const p05 = Number.isFinite(drift.p05) ? drift.p05 : null;
  const p50 = Number.isFinite(drift.p50) ? drift.p50 : null;
  if (p05 === null || p50 === null) return null;
  return {
    p05,
    p50,
    min: Number.isFinite(drift.min) ? drift.min : null,
    max: Number.isFinite(drift.max) ? drift.max : null,
    mean: Number.isFinite(drift.mean) ? drift.mean : null,
    method: drift.percentileMethod ?? PERCENTILE_METHOD,
    count: Number.isFinite(drift.count) ? drift.count : null,
  };
}
