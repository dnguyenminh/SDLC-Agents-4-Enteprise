// SA4E-445 — Vòng 6.2 (HM4) — the CELLS of the compaction measurement tables.
//
// (One concern per file: the measurement CLI stays ≤ 200 dòng — the cells of
// the tables live here.)
//
// NGỮ NGHĨA:
//   - `metricCell` — the value of ONE counter of the artifact ("KHÔNG CÓ
//     artifact" when the worker has NO artifact at all);
//   - `foldFailedCell` — the FAILED folds (SA4E-445 Vòng 6.2 — TA fix F9):
//     `OK` = no rejected fold · `N/A` = no artifact · the number = the trips
//     whose fold was rejected (the ratio guard ⇒ the heuristic carried the
//     trip). It is NEVER a FAIL-LOUD;
//   - `digestSourceCell` — the SOURCE of the digest (HM4): `llmOk/fallback` =
//     the digests the LLM REALLY wrote vs the digests that fell back to the
//     heuristic. It closes the BLIND SPOT of the metrics (before, a heuristic
//     digest looked exactly like a model-written one). SA4E-445 Vòng 6.2.1: a
//     counter ABSENT from the artifact prints `MISSING` — NEVER 0 (0 has a
//     meaning: "no LLM digest"); a run of the code BEFORE 6.2.1 has no counter;
//   - `digestTotalCell` / `digestRatioCell` — the same rule for the TOTALS of
//     the run (the ratio is MISSING when the counters are incomplete);
//   - `totalCell` — the same rule for a TOTAL of the run.

/** The cell of the metrics of ONE worker ("KHÔNG CÓ artifact" when it is missing). */
export function metricCell(row, key) {
  return row.metricsPresent ? String(row.metrics[key]) : 'KHÔNG CÓ artifact';
}

/** The cell of the FAILED folds of ONE worker (TA fix F9). */
export function foldFailedCell(row) {
  if (!row.metricsPresent) return 'N/A';
  const failed = row.metrics.compactionFoldFailed ?? 0;
  return failed > 0 ? String(failed) : 'OK';
}

/** The cell of the DIGEST SOURCE of ONE worker (HM4). */
export function digestSourceCell(row) {
  if (!row.metricsPresent) return 'N/A';
  const ok = row.metrics.digestLlmSucceeded;
  const fallback = row.metrics.digestFallbackCount;
  return `${ok ?? 'MISSING'}/${fallback ?? 'MISSING'}`;
}

/** The cell of a TOTAL of the digest counters (MISSING ≠ 0 — Vòng 6.2.1). */
export function digestTotalCell(totals, key) {
  const value = totals[key];
  return value === null || value === undefined ? 'MISSING' : String(value);
}

/** The cell of the RATIO of the digest counters (MISSING when they are incomplete). */
export function digestRatioCell(totals) {
  const ratio = totals.digestLlmSucceededOverTrips;
  if (ratio === null || ratio === undefined) {
    return 'MISSING (counter không đủ ⇒ KHÔNG giả định 0)';
  }
  return `${ratio.toFixed(2)} (${totals.digestLlmSucceeded}/${totals.trips} trips)`;
}

/** The cell of a TOTAL ("KHÔNG CÓ artifact" when the data is incomplete). */
export function totalCell(totals, key) {
  return totals.metricsComplete ? String(totals[key]) : 'KHÔNG CÓ artifact';
}
