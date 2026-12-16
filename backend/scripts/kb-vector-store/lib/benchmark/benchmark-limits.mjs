/**
 * benchmark-limits.mjs — the declared limitations + the interim banner.
 *
 * SA4E-467 (TDD §9.3.4, N4). The PURE logic lives in
 * `src/modules/memory/vector/benchmark-limits.ts` (the unit tests and the
 * operator script share ONE implementation) — this module is the script-side
 * façade that keeps the import path stable.
 */
export {
  INTERIM_BANNER,
  buildLimits,
  buildProvisional,
} from '../../../../src/modules/memory/vector/benchmark-limits.ts';
