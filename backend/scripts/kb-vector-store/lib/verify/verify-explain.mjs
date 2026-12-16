/**
 * verify-explain.mjs — the ANN plan evidence of the verification list.
 *
 * SA4E-467 (TDD §4.8.3, V-7). The TDD defines V-7 on the **≥10k corpus**:
 * on a small corpus the PostgreSQL planner legitimately prefers a sequential
 * scan, so the check must not fail there. The ≥10k proof is the EXPLAIN of
 * the benchmark (the only place where a ≥10k corpus exists) — it is read
 * from its artefact, READ-ONLY.
 */
import fs from 'node:fs';
import path from 'node:path';
import { EVIDENCE_DIR } from '../kb-vector-evidence.mjs';
import {
  ANN_PLAN_CORPUS_THRESHOLD,
  evaluateAnnPlan,
} from '../../../../src/modules/memory/vector/ann-plan-evidence.ts';

/** The artefact that carries the ≥10k EXPLAIN of the benchmark. */
export const BENCHMARK_ARTEFACT = 'kb-vector-benchmark-apply.report.json';

/**
 * Read the ≥10k EXPLAIN proof of the benchmark (null when it does not exist).
 *
 * The artefact is READ-ONLY here — the verifier never writes the corpus.
 */
export function readBenchmarkPlanProof() {
  const file = path.join(EVIDENCE_DIR, BENCHMARK_ARTEFACT);
  if (!fs.existsSync(file)) return null;
  try {
    const data = JSON.parse(fs.readFileSync(file, 'utf8'));
    const corpusRows = Number(data?.corpus?.corpusRows ?? 0);
    if (corpusRows < ANN_PLAN_CORPUS_THRESHOLD) return null;
    return {
      file: BENCHMARK_ARTEFACT,
      corpusRows,
      usesIndex: Boolean(data?.explain?.usesIndex),
      measuredAt: data?.measuredAt ?? null,
    };
  } catch {
    return null;
  }
}

/** The V-7 verdict of the verification report. */
export function evaluateV7(explainPlan, searchableRows) {
  return evaluateAnnPlan(explainPlan, searchableRows, readBenchmarkPlanProof());
}
