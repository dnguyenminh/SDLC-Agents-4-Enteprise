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

/** The counter totals of the run (the sums + the max + the over-budget workers). */
function counterTotals(workers, budgetMs) {
  const sum = (key) => workers.reduce((s, w) => s + (w.metrics?.[key] ?? 0), 0);
  const max = (key) => Math.max(0, ...workers.map((w) => w.metrics?.[key] ?? 0));
  return {
    compactionLlmCalls: sum('compactionLlmCalls'),
    compactionFoldPasses: sum('compactionFoldPasses'),
    compactionFoldFailed: sum('compactionFoldFailed'),
    totalCompactionMs: sum('totalCompactionMs'),
    maxCompactionMsPerWorker: max('totalCompactionMs'),
    overBudgetWorkers: workers.filter((w) => (w.metrics?.totalCompactionMs ?? 0) > budgetMs).map((w) => w.tab8),
  };
}

/** The totals of the run (the workers + the budget). */
export function totalsOf(workers, budgetMs) {
  const g = artifactGroups(workers);
  return {
    workerCount: workers.length,
    workersWithMetrics: workers.length - g.missing.length,
    workersWithoutMetrics: g.missing,
    allWorkersHaveMetrics: g.missing.length === 0,
    metricsComplete: g.withTripsMissing.length === 0,
    workersWithTripsMissingMetrics: g.withTripsMissing,
    workersNoTripsNoMetrics: g.noTripsNoMetrics,
    trips: workers.reduce((s, w) => s + w.trips, 0),
    events: workers.reduce((s, w) => s + w.events, 0),
    eventsStarted: workers.reduce((s, w) => s + w.eventsStarted, 0),
    eventsEnded: workers.reduce((s, w) => s + w.eventsEnded, 0),
    digestInjected: workers.reduce((s, w) => s + w.digestInjected, 0),
    ...counterTotals(workers, budgetMs),
  };
}
