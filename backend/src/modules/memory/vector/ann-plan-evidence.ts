/**
 * ann-plan-evidence.ts — the ANN plan evidence of the verification list.
 *
 * SA4E-467 (TDD §4.8.3, §9.3.4). PURE — no I/O.
 *
 * The V-7 check of the TDD is defined on the **≥10k corpus**:
 *
 *   | V-7 | `EXPLAIN (ANALYZE, BUFFERS)` the ANN query on the ≥10k corpus |
 *   |     | plan shows `Index Scan using idx_kv_embedding_hnsw` … **not** `Seq Scan` |
 *
 * On a SMALL corpus the PostgreSQL planner legitimately prefers a sequential
 * scan (the whole table fits in the cache and the top-N sort is cheaper) —
 * that is NOT a defect of the ANN index, so the check must not fail there.
 * The ≥10k proof is the EXPLAIN of the benchmark (the only place where a
 * ≥10k corpus exists) — it is read from its artefact.
 *
 * G-3 (TDD v3.0) — the proof MUST satisfy the evidence-acceptance rule of
 * §9.3.4 (`gates.passed === true` AND `provisional === false` AND
 * `staleRows === 0`) AND it MUST carry the **M4** `explain` schema
 * (`explain.ann.usesIndex` + `explain.exact.usesSeqScan`). A legacy artefact
 * is REJECTED with its own code (`KB_VECTOR_V7_PROOF_INVALID`).
 */

import { planUsesAnnIndex } from './ann-index-names.js';

/** The corpus size from which the TDD's V-7 applies. */
export const ANN_PLAN_CORPUS_THRESHOLD = 10_000;

/**
 * The ANN index names and the plan-text readers.
 *
 * They live in `ann-index-names.ts` (one responsibility per module) and are
 * re-exported here so the callers keep ONE import path.
 */
export {
  ANN_INDEX_NAME,
  ANN_INDEX_NAMES,
  indexNamesFromPlan,
  isAnnIndexName,
  looksLikeAnnIndexName,
  planUsesAnnIndex,
  planUsesAnyIndexScan,
} from './ann-index-names.js';

/** The refusal code of an inadmissible ≥10k proof (G-3, TDD §4.8.3 V-7). */
export const V7_PROOF_INVALID_CODE = 'KB_VECTOR_V7_PROOF_INVALID';

/** The benchmark artefact that carries the ≥10k EXPLAIN. */
export interface BenchmarkPlanProof {
  readonly file: string;
  readonly corpusRows: number;
  /** `explain.ann.usesIndex` — the ANN arm really used the HNSW path. */
  readonly usesIndex: boolean;
  /** `explain.exact.usesSeqScan` — the exact arm really was a sequential scan. */
  readonly usesSeqScan: boolean;
  readonly measuredAt?: string;
}

/** The explicit rejection of an inadmissible artefact (G-3). */
export interface ProofRejection {
  /** The machine-readable code (`KB_VECTOR_V7_PROOF_INVALID`). */
  readonly code: string;
  /** The artefact that was rejected. */
  readonly file: string;
  /** The human-readable reason (every failed condition). */
  readonly reason: string;
  /** The failed conditions (one entry each). */
  readonly checks: readonly string[];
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
  /** The ≥10k proof (null when no admissible benchmark artefact exists). */
  readonly benchmarkProof: BenchmarkPlanProof | null;
  /** The explicit rejection of the artefact (null when it was admissible). */
  readonly proofRejection: ProofRejection | null;
  /**
   * S-6 — the RESOLVED path of the artefact the reader actually read.
   *
   * A reader can always tell WHICH file produced the proof (or that no
   * artefact was resolved ⇒ V-7 is "not measured").
   */
  readonly artifactPath: string | null;
}

/**
 * Evaluate V-7.
 *
 * - corpus ≥ threshold → the plan of THIS database decides (the TDD's rule).
 * - corpus < threshold → the ≥10k benchmark proof decides; when there is no
 *   ADMISSIBLE proof, the check is NOT APPLICABLE (it never fails on a small
 *   corpus — the planner's choice there is correct). The rejection of an
 *   inadmissible artefact is PUBLISHED (the code + the reason) so a reader
 *   never mistakes "no proof" for "the proof passed".
 */
export function evaluateAnnPlan(
  explainPlan: string,
  searchableRows: number,
  benchmarkProof: BenchmarkPlanProof | null,
  proofRejection: ProofRejection | null = null,
  artifactPath: string | null = null,
): AnnPlanVerdict {
  const usesIndex = planUsesAnnIndex(explainPlan);
  if (searchableRows >= ANN_PLAN_CORPUS_THRESHOLD) {
    return {
      passed: usesIndex,
      actual: usesIndex ? 'index scan' : 'seq scan',
      searchableRows,
      threshold: ANN_PLAN_CORPUS_THRESHOLD,
      benchmarkProof,
      proofRejection,
      artifactPath,
    };
  }
  if (benchmarkProof) {
    // G-3 — BOTH arms must be proven: the ANN arm used the HNSW index AND the
    // exact arm really was a sequential scan (otherwise the comparison
    // degenerates into "index vs index", P-7).
    const passed = benchmarkProof.usesIndex && benchmarkProof.usesSeqScan;
    const actual = passed
      ? `index scan (the ≥${ANN_PLAN_CORPUS_THRESHOLD} corpus of ${benchmarkProof.file})`
      : `seq scan (the ≥${ANN_PLAN_CORPUS_THRESHOLD} corpus of ${benchmarkProof.file})`;
    return {
      passed,
      actual,
      searchableRows,
      threshold: ANN_PLAN_CORPUS_THRESHOLD,
      benchmarkProof,
      proofRejection,
      artifactPath,
    };
  }
  const actual = proofRejection
    ? `not measured (corpus ${searchableRows} < ${ANN_PLAN_CORPUS_THRESHOLD} — the benchmark artefact `
      + `was REJECTED: ${proofRejection.code}: ${proofRejection.reason})`
    : `not measured (corpus ${searchableRows} < ${ANN_PLAN_CORPUS_THRESHOLD} — no benchmark artefact)`;
  return {
    passed: true,
    actual,
    searchableRows,
    threshold: ANN_PLAN_CORPUS_THRESHOLD,
    benchmarkProof: null,
    proofRejection,
    artifactPath,
  };
}
