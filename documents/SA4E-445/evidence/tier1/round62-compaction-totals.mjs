// SA4E-445 — Vòng 6.2 (bổ sung #2) — the TOTALS + the FAIL-LOUD split của bộ đo.
//
// SM follow-up #2 — bỏ "báo động giả": trước đây BẤT KỲ worker thiếu
// `compaction-metrics.json` đều làm FAIL-LOUD. Nhưng worker KHÔNG có trip thì
// ĐÚNG là không có artifact (không compaction ⇒ không ghi file) ⇒ không phải lỗi.
// ⇒ 2 nhóm rời nhau:
//   - `workersWithTripsMissingMetrics` = CÓ trip mà thiếu artifact ⇒ FAIL-LOUD THẬT;
//   - `workersNoTripsNoMetrics`       = 0 trip mà thiếu artifact ⇒ N/A (ĐÚNG).

/** The workers of EACH artifact group (the FAIL-LOUD split — no false alarm). */
export function artifactGroups(workers) {
  return {
    missing: workers.filter((w) => !w.metricsPresent).map((w) => w.tab8),
    withTripsMissing: workers.filter((w) => w.trips > 0 && !w.metricsPresent).map((w) => w.tab8),
    noTripsNoMetrics: workers.filter((w) => w.trips === 0 && !w.metricsPresent).map((w) => w.tab8),
  };
}

/**
 * The sum of a counter that may be ABSENT in the artifacts.
 *
 * SA4E-445 Vòng 6.2.1: `value = null` when NO artifact carries the field (the
 * run is of the code BEFORE 6.2.1) — the total is then "unknown", NOT 0.
 * `missing` lists the workers whose artifact exists but LACKS the field.
 */
function counterSum(workers, key) {
  const known = workers.filter((w) => w.metricsPresent && w.metrics?.[key] !== null && w.metrics?.[key] !== undefined);
  const missing = workers.filter((w) => w.metricsPresent && (w.metrics?.[key] === null || w.metrics?.[key] === undefined)).map((w) => w.tab8);
  return {
    value: known.length ? known.reduce((s, w) => s + w.metrics[key], 0) : null,
    missing,
    complete: missing.length === 0,
  };
}

/** The totals of the 2 digest counters (the source of the digest — HM4). */
function digestTotals(workers, trips, valid) {
  const ok = counterSum(workers, 'digestLlmSucceeded');
  const fallback = counterSum(workers, 'digestFallbackCount');
  const missing = [...new Set([...ok.missing, ...fallback.missing])];
  const noArtifact = workers.filter((w) => !w.metricsPresent).map((w) => w.tab8);
  const complete = ok.complete && fallback.complete;
  return {
    digestLlmSucceeded: ok.value,
    digestFallbackCount: fallback.value,
    // The ratio is exact only when EVERY artifact-bearing worker carries the
    // counters (`complete`) AND the run is valid (`valid` = no worker with a
    // trip lacks its artifact ⇒ a worker without an artifact has 0 trip ⇒ it
    // contributes 0 to both the numerator and the denominator).
    digestLlmSucceededOverTrips: complete && valid && trips > 0 ? ok.value / trips : null,
    digestCountersMissingWorkers: missing,
    digestCountersNoArtifactWorkers: noArtifact,
    digestCountersComplete: complete,
  };
}

/** The counter totals of the run (the sums + the max + the over-budget workers). */
function counterTotals(workers, budgetMs, trips, valid) {
  const sum = (key) => workers.reduce((s, w) => s + (w.metrics?.[key] ?? 0), 0);
  const max = (key) => Math.max(0, ...workers.map((w) => w.metrics?.[key] ?? 0));
  return {
    compactionLlmCalls: sum('compactionLlmCalls'),
    compactionFoldPasses: sum('compactionFoldPasses'),
    compactionFoldFailed: sum('compactionFoldFailed'),
    // SA4E-445 Vòng 6.2 (HM4): the SOURCE of the digest (the LLM digest vs
    // the heuristic fallback) — the blind spot of the metrics is closed.
    // Vòng 6.2.1: MISSING (null) when the artifacts do NOT carry the counter.
    ...digestTotals(workers, trips, valid),
    totalCompactionMs: sum('totalCompactionMs'),
    maxCompactionMsPerWorker: max('totalCompactionMs'),
    overBudgetWorkers: workers.filter((w) => (w.metrics?.totalCompactionMs ?? 0) > budgetMs).map((w) => w.tab8),
  };
}

/** The totals of the run (the workers + the budget). */
export function totalsOf(workers, budgetMs) {
  const g = artifactGroups(workers);
  const trips = workers.reduce((s, w) => s + w.trips, 0);
  return {
    workerCount: workers.length,
    workersWithMetrics: workers.length - g.missing.length,
    workersWithoutMetrics: g.missing,
    allWorkersHaveMetrics: g.missing.length === 0,
    metricsComplete: g.withTripsMissing.length === 0,
    workersWithTripsMissingMetrics: g.withTripsMissing,
    workersNoTripsNoMetrics: g.noTripsNoMetrics,
    trips,
    events: workers.reduce((s, w) => s + w.events, 0),
    eventsStarted: workers.reduce((s, w) => s + w.eventsStarted, 0),
    eventsEnded: workers.reduce((s, w) => s + w.eventsEnded, 0),
    digestInjected: workers.reduce((s, w) => s + w.digestInjected, 0),
    ...counterTotals(workers, budgetMs, trips, g.withTripsMissing.length === 0),
  };
}
