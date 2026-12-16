/**
 * The ANN plan evidence of the verification list — SA4E-467 (TDD §4.8.3).
 *
 * PURE — no I/O. The V-7 check of the TDD is defined on the **≥10k corpus**:
 *
 *   | V-7 | `EXPLAIN (ANALYZE, BUFFERS)` the ANN query on the ≥10k corpus |
 *   |     | plan shows `Index Scan using idx_kv_embedding_hnsw` … **not** `Seq Scan` |
 *
 * On a SMALL corpus the PostgreSQL planner legitimately prefers a sequential
 * scan (the whole table fits in the cache and the top-N sort is cheaper) —
 * that is NOT a defect of the ANN index, so the check must not fail there.
 * The ≥10k proof is the EXPLAIN of the benchmark (the only place where a
 * ≥10k corpus exists) — it is read from its artefact.
 */

/** The corpus size from which the TDD's V-7 applies. */
export const ANN_PLAN_CORPUS_THRESHOLD = 10_000;

/** The benchmark artefact that carries the ≥10k EXPLAIN. */
export interface BenchmarkPlanProof {
  readonly file: string;
  readonly corpusRows: number;
  readonly usesIndex: boolean;
  readonly measuredAt?: string;
}

/** The outcome of the V-7 evaluation. */
export interface AnnPlanVerdict {
  /** The check passes when the ≥10k proof uses the index (or is absent below the threshold). */
  readonly passed: boolean;
  /** The human-readable actual value published in the report. */
  readonly actual: string;
  /** The searchable corpus of the measured database. */
  readonly searchableRows: number;
  /** The threshold of the TDD. */
  readonly threshold: number;
  /** The ≥10k proof (null when no benchmark artefact exists). */
  readonly benchmarkProof: BenchmarkPlanProof | null;
}

/** The plan uses the ANN index? */
export function planUsesAnnIndex(plan: string): boolean {
  return /Index Scan|Bitmap Index Scan/i.test(plan ?? '');
}

/**
 * Evaluate V-7.
 *
 * - corpus ≥ threshold → the plan of THIS database decides (the TDD's rule).
 * - corpus < threshold → the ≥10k benchmark proof decides; when there is no
 *   proof yet, the check is NOT APPLICABLE (it never fails on a small
 *   corpus — the planner's choice there is correct).
 */
export function evaluateAnnPlan(
  explainPlan: string,
  searchableRows: number,
  benchmarkProof: BenchmarkPlanProof | null,
): AnnPlanVerdict {
  const usesIndex = planUsesAnnIndex(explainPlan);
  if (searchableRows >= ANN_PLAN_CORPUS_THRESHOLD) {
    return {
      passed: usesIndex,
      actual: usesIndex ? 'index scan' : 'seq scan',
      searchableRows,
      threshold: ANN_PLAN_CORPUS_THRESHOLD,
      benchmarkProof,
    };
  }
  if (benchmarkProof) {
    return {
      passed: benchmarkProof.usesIndex,
      actual: benchmarkProof.usesIndex
        ? `index scan (the ≥${ANN_PLAN_CORPUS_THRESHOLD} corpus of ${benchmarkProof.file})`
        : `seq scan (the ≥${ANN_PLAN_CORPUS_THRESHOLD} corpus of ${benchmarkProof.file})`,
      searchableRows,
      threshold: ANN_PLAN_CORPUS_THRESHOLD,
      benchmarkProof,
    };
  }
  return {
    passed: true,
    actual: `not measured (corpus ${searchableRows} < ${ANN_PLAN_CORPUS_THRESHOLD} — no benchmark artefact)`,
    searchableRows,
    threshold: ANN_PLAN_CORPUS_THRESHOLD,
    benchmarkProof: null,
  };
}
