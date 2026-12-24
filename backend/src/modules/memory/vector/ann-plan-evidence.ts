/**
 * ann-plan-evidence.ts — the ANN plan evidence of the verification list.
 *
 * SA4E-467 (TDD §4.8.3, §9.3.4). PURE — no I/O.
 *
 * The V-7 check of the TDD is defined on the **≥10k corpus**: the plan of the
 * ANN query must show `Index Scan using idx_kv_embedding_hnsw` … **not**
 * `Seq Scan`. On a SMALL corpus the PostgreSQL planner legitimately prefers
 * a sequential scan ⇒ the check must not fail there; the ≥10k proof is the
 * EXPLAIN of the benchmark (the only place where a ≥10k corpus exists).
 *
 * G-3 (TDD v3.0) — the proof MUST satisfy the evidence-acceptance rule of
 * §9.3.4 (`gates.passed === true` AND `provisional === false` AND
 * `staleRows === 0`) AND it MUST carry the **M4** `explain` schema
 * (`explain.ann.usesIndex` + `explain.exact.usesSeqScan`). A legacy artefact
 * is REJECTED with its own code (`KB_VECTOR_V7_PROOF_INVALID`).
 */

import {
  indexNamesFromPlan,
  looksLikeAnnIndexName,
  planUsesAnnIndex,
  planUsesAnyIndexScan,
} from './ann-index-names.js';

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

/**
 * F-11 — the explicit label of the HEURISTIC values of the verdict: they are
 * PUBLISHED for transparency ONLY and NEVER decide the verdict (the
 * exact-name whitelist `isAnnIndexName` is the only decider — G-5 / M1).
 */
export const HEURISTIC_LABEL = 'heuristic — published for transparency only; it NEVER decides the V-7 verdict (the exact-name whitelist is the only decider)';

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
  /**
   * F-10 — `null` means **NOT MEASURED** (no admissible ≥10k proof on a
   * corpus below the threshold): NEITHER a pass NOR a failure. TDD §4.8.3
   * (V-7 clause (iii) + S-6): "otherwise ⇒ V-7 is NOT MEASURED … it never
   * passes by default" ⇒ a default `true` was a FALSE GREEN.
   */
  readonly passed: boolean | null;  /** The human-readable actual value published in the report. */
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
  /**
   * F-11 — the index names that merely LOOK like an ANN index (the heuristic).
   *
   * PUBLISHED for transparency with its label (`heuristicLabel`) — it NEVER
   * decides the verdict.
   */
  readonly looksLikeAnn: readonly string[];
  /** F-11 — the loose "any index scan" proxy (published, never decisive). */
  readonly usesAnyIndexScan: boolean;
  /** F-11 — the explicit label of the two heuristic values above. */
  readonly heuristicLabel: string;
}

/**
 * F-11 — the HEURISTIC values of the verdict (published, never decisive): the
 * exact-name whitelist (`isAnnIndexName`) stays the ONLY decider.
 */
function heuristicOf(explainPlan: string) {
  return {
    looksLikeAnn: indexNamesFromPlan(explainPlan).filter(looksLikeAnnIndexName),
    usesAnyIndexScan: planUsesAnyIndexScan(explainPlan),
    heuristicLabel: HEURISTIC_LABEL,
  };
}

/**
 * Evaluate V-7.
 *
 * - corpus ≥ threshold → the plan of THIS database decides (the TDD's rule).
 * - corpus < threshold → the ≥10k benchmark proof decides; when there is no
 *   ADMISSIBLE proof, the check is NOT MEASURED (F-10: `passed: null` — it
 *   never fails on a small corpus — the planner's choice there is correct —
 *   and it NEVER passes by default either). The rejection of an inadmissible
 *   artefact is PUBLISHED (the code + the reason) so a reader never mistakes
 *   "no proof" for "the proof passed".
 */
export function evaluateAnnPlan(
  explainPlan: string,
  searchableRows: number,
  benchmarkProof: BenchmarkPlanProof | null,
  proofRejection: ProofRejection | null = null,
  artifactPath: string | null = null,
): AnnPlanVerdict {
  // F-11 — the heuristic values are PUBLISHED (with their label); they NEVER
  // decide the verdict.
  const heuristic = heuristicOf(explainPlan);
  const decision = decideV7(explainPlan, searchableRows, benchmarkProof, proofRejection);
  return {
    ...decision,
    searchableRows,
    threshold: ANN_PLAN_CORPUS_THRESHOLD,
    proofRejection,
    artifactPath,
    ...heuristic,
  };
}
/** The V-7 decision of one run: the verdict, its published value and the proof it rests on. */
function decideV7(
  explainPlan: string,
  searchableRows: number,
  benchmarkProof: BenchmarkPlanProof | null,
  proofRejection: ProofRejection | null,
): Pick<AnnPlanVerdict, 'passed' | 'actual' | 'benchmarkProof'> {
  if (searchableRows >= ANN_PLAN_CORPUS_THRESHOLD) {
    const usesIndex = planUsesAnnIndex(explainPlan);
    return { passed: usesIndex, actual: usesIndex ? 'index scan' : 'seq scan', benchmarkProof };
  }
  if (benchmarkProof) {
    // G-3 — BOTH arms must be proven: the ANN arm used the HNSW index AND the
    // exact arm really was a sequential scan (otherwise the comparison
    // degenerates into "index vs index", P-7).
    const passed = benchmarkProof.usesIndex && benchmarkProof.usesSeqScan;
    const kind = passed ? 'index scan' : 'seq scan';
    return {
      passed,
      actual: `${kind} (the ≥${ANN_PLAN_CORPUS_THRESHOLD} corpus of ${benchmarkProof.file})`,
      benchmarkProof,
    };
  }
  // F-10 — no admissible ≥10k proof ⇒ V-7 is NOT MEASURED (`null`): it never
  // passes by default (TDD §4.8.3 V-7 clause (iii) + S-6) and it is not a
  // failure either (the small corpus is not the subject of V-7).
  return { passed: null, actual: notMeasuredText(searchableRows, proofRejection), benchmarkProof: null };
}
/** The published "not measured" value — names the REJECTED artefact when there was one. */
function notMeasuredText(searchableRows: number, proofRejection: ProofRejection | null): string {
  const head = `not measured (corpus ${searchableRows} < ${ANN_PLAN_CORPUS_THRESHOLD}`;
  if (!proofRejection) return `${head} — no benchmark artefact)`;
  return `${head} — the benchmark artefact was REJECTED: ${proofRejection.code}: ${proofRejection.reason})`;
}
