/**
 * The recall / latency statistics of the ANN benchmark — SA4E-467 (TDD §9.3).
 *
 * PURE — no I/O. The benchmark CLI (a `.mjs` script) and its unit test share
 * this module, so the reported per-query recall can never drift from the
 * computed one (the regression that published 200 `null` entries).
 *
 * TDD §9.3: the report carries "per-query recall (min / p5 / p50 / mean), the
 * aggregated recall@10, the ef_search sweep, the p50/p95/p99 per mode".
 */

/** The per-query recall statistics of one `ef_search` point. */
export interface RecallStats {
  /** The mean recall@10 over the query set (the headline number). */
  readonly mean: number;
  /** The worst single query. */
  readonly min: number;
  /** The 5th percentile of the per-query recall. */
  readonly p5: number;
  /** The median of the per-query recall. */
  readonly p50: number;
  /** The per-query recall of every query — the RAW series (never `null`). */
  readonly perQuery: number[];
}

/** The latency summary of one measurement series. */
export interface LatencyStats {
  readonly count: number;
  readonly p50: number;
  readonly p95: number;
  readonly p99: number;
  readonly max: number;
  readonly meanMs: number;
}

/** One measured point of the `ef_search` sweep. */
export interface SweepPoint {
  readonly efSearch: number;
  readonly recall: RecallStats;
  readonly latency: LatencyStats;
}

/** Round to 4 decimals (the precision of the published report). */
function round(value: number): number {
  return Number(value.toFixed(4));
}

/**
 * The quantile of a SORTED series.
 *
 * The `at(q)` convention: the index is `floor(q × n)` (the same convention the
 * latency summary uses) ⇒ for n = 200, p5 = the 11th smallest value.
 */
export function percentile(sorted: readonly number[], q: number): number {
  if (sorted.length === 0) return 0;
  const index = Math.min(sorted.length - 1, Math.max(0, Math.floor(q * sorted.length)));
  return sorted[index];
}

/**
 * recall@10 = (1/n) · Σ |top10_exact ∩ top10_ann| / 10.
 *
 * `exact[i]` and `ann[i]` are the top-10 `entry_id` lists of the SAME query.
 * The per-query series is returned verbatim — the caller publishes it, so it
 * must be the real numbers (a `null` in the artefact is a defect).
 */
export function recallAt10(
  exact: readonly (readonly number[])[],
  ann: readonly (readonly number[])[],
): RecallStats {
  const perQuery = exact.map((ids, index) => {
    const other = new Set(ann[index] ?? []);
    const hits = ids.filter((id) => other.has(id)).length;
    return hits / 10;
  });
  const sorted = [...perQuery].sort((a, b) => a - b);
  const mean = perQuery.reduce((sum, v) => sum + v, 0) / (perQuery.length || 1);
  return {
    mean: round(mean),
    min: round(sorted[0] ?? 0),
    p5: round(percentile(sorted, 0.05)),
    p50: round(percentile(sorted, 0.5)),
    perQuery: perQuery.map((v) => round(v)),
  };
}

/** The p50 / p95 / p99 / max / mean of a latency series (milliseconds). */
export function summariseLatency(latencies: readonly number[]): LatencyStats {
  const sorted = [...latencies].sort((a, b) => a - b);
  const mean = sorted.reduce((s, v) => s + v, 0) / (sorted.length || 1);
  return {
    count: sorted.length,
    p50: percentile(sorted, 0.5),
    p95: percentile(sorted, 0.95),
    p99: percentile(sorted, 0.99),
    max: sorted[sorted.length - 1] ?? 0,
    meanMs: Number(mean.toFixed(3)),
  };
}

/** The raw ratio (the overhead included) — the original published number. */
export function ratio(exactP95: number, annP95: number): number {
  return Number((exactP95 / Math.max(1, annP95)).toFixed(2));
}

/** The NET ratio — the overhead subtracted from BOTH sides (never negative). */
export function netRatio(
  exactP95: number,
  annP95: number,
  exactOverhead: number,
  annOverhead: number,
): number {
  const exactNet = Math.max(0.1, exactP95 - exactOverhead);
  const annNet = Math.max(0.1, annP95 - annOverhead);
  return Number((exactNet / annNet).toFixed(2));
}

/**
 * The published `ef_search` sweep — one entry per measured point.
 *
 * The `perQuery` series stays INSIDE the point (it is never published per
 * point — only the chosen point publishes it) but the min / p5 / p50 of that
 * series are published for every point (TDD §9.3).
 */
export function publishSweep(
  points: readonly SweepPoint[],
  exactP95: number,
  overhead: { exactP95Ms: number; annP95Ms: number },
): Array<Record<string, number>> {
  return points.map((point) => ({
    efSearch: point.efSearch,
    recallAt10: point.recall.mean,
    recallMin: point.recall.min,
    recallP5: point.recall.p5,
    recallP50: point.recall.p50,
    perQueryMin: point.recall.min,
    perQueryP5: point.recall.p5,
    perQueryP50: point.recall.p50,
    p95Ms: point.latency.p95,
    p50Ms: point.latency.p50,
    p99Ms: point.latency.p99,
    p95Ratio: ratio(exactP95, point.latency.p95),
    p95RatioNet: netRatio(
      exactP95, point.latency.p95, overhead.exactP95Ms, overhead.annP95Ms,
    ),
  }));
}

/**
 * The published `recall` section of the artefact.
 *
 * `perQuery` is the RAW series of the CHOSEN `ef_search` — a real number per
 * query (the regression published 200 `null` entries).
 */
export function publishRecall(chosen: SweepPoint): Record<string, unknown> {
  return {
    chosenEfSearch: chosen.efSearch,
    recallAt10: chosen.recall.mean,
    recallMin: chosen.recall.min,
    recallP5: chosen.recall.p5,
    recallP50: chosen.recall.p50,
    perQuery: chosen.recall.perQuery,
    perQueryCount: chosen.recall.perQuery.length,
    perQueryMin: chosen.recall.min,
    perQueryP5: chosen.recall.p5,
    perQueryP50: chosen.recall.p50,
  };
}
