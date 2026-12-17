/**
 * verify-v6prime-criterion.mjs — the published criterion of V-6′ (D33, v3.3).
 *
 * SA4E-467 TDD §4.8.3.1 — the string is copied VERBATIM from the TDD
 * (§4.8.3.2, the code block). It MUST name `0,30`, `0,10`, `0,90`, `0,95`
 * and `1,96` and it MUST NOT name the withdrawn v3.1 absolute floor — the
 * criterion string is what a reader reads FIRST.
 */
export const V6P_CRITERION = [
  "V-6' (TDD §4.8.3.1, v3.3) — the drift-invariant replacement of the withdrawn V-6.",
  '(a) mismatch floor: p05(cosine) >= max(0,30 ; p05_population - 0,10) AND median(cosine) >= 0,90',
  '(over the id-stratified sample; the percentiles use the linear interpolation of PERCENTILE.INC;',
  'p05_population is the 5th percentile of the WHOLE pinned population measured in the SAME run;',
  'the absolute floor 0,30 is the anti-collapse anchor — it is calibrated on the measured',
  'p05_population = 0,362802 and it is 0,10 above the wrong-space level 0,20;',
  'the relative term p05(cosine) >= p05_population - 0,10 is a companion only — it is vacuous',
  'against a wrong space, where both sides collapse together).',
  '(b) drift self-consistency: |r_s - r_pop| <= 0,20 + 1,96 * sqrt(r_pop * (1 - r_pop) / n)',
  'AND median_population >= 0,90 (the anti-collapse guard)',
  'where n = the rows actually sampled, r_s = the sampled share of cosine < 0,95 and',
  'r_pop = the V-10 driftedRate measured in the SAME run over the SAME population.',
  '(c) V-10 is reporting-only and V-5 / V-9 / V-1d / V-2 / V-11 are unchanged',
  '(same thresholds, same severity). A non-finite cosine is NOT comparable: it is counted',
  'as a failure of the comparison (never as "not drifted") and published in nonComparable.',
].join(' ');
