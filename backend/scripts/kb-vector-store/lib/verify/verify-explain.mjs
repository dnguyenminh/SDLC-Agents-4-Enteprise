/**
 * verify-explain.mjs — the ANN plan evidence of the verification list.
 *
 * SA4E-467 (TDD §4.8.3, §9.3.4). The TDD defines V-7 on the **≥10k corpus**:
 * on a small corpus the PostgreSQL planner legitimately prefers a sequential
 * scan, so the check must not fail there. The ≥10k proof is the EXPLAIN of
 * the benchmark (the only place where a ≥10k corpus exists) — it is read
 * from its artefact, READ-ONLY.
 *
 * G-3 (TDD v3.0) — the reader is STRICT:
 *   1. it reads the **M4** schema (`explain.ann.usesIndex` +
 *      `explain.exact.usesSeqScan`) — a legacy (flat) `explain` is REJECTED;
 *   2. it applies the evidence-acceptance rule of §9.3.4
 *      (`gates.passed === true` AND `provisional === false` AND
 *      `staleRows === 0`);
 *   3. every rejection carries its OWN code (`KB_VECTOR_V7_PROOF_INVALID`)
 *      and the reasons — the reader NEVER treats a missing field as `false`
 *      and NEVER accepts a legacy artefact as if it were the M4 proof.
 */
import fs from 'node:fs';
import path from 'node:path';
import { EVIDENCE_DIR } from '../kb-vector-evidence.mjs';
import {
  ANN_PLAN_CORPUS_THRESHOLD,
  evaluateAnnPlan,
  V7_PROOF_INVALID_CODE,
} from '../../../../src/modules/memory/vector/ann-plan-evidence.ts';

/** The artefact that carries the ≥10k EXPLAIN of the benchmark. */
export const BENCHMARK_ARTEFACT = 'kb-vector-benchmark-apply.report.json';

/** Build the explicit rejection of an inadmissible artefact (G-3). */
function reject(file, checks) {
  return {
    code: V7_PROOF_INVALID_CODE,
    file,
    reason: checks.join(' · '),
    checks,
  };
}

/**
 * Read the ≥10k EXPLAIN proof of the benchmark.
 *
 * Returns `{ proof, rejection }` — the proof is non-null ONLY when the
 * artefact is admissible (the M4 schema + the evidence-acceptance rule).
 * The artefact is READ-ONLY here — the verifier never writes the corpus.
 */
export function readBenchmarkPlanProof() {
  const file = path.join(EVIDENCE_DIR, BENCHMARK_ARTEFACT);
  if (!fs.existsSync(file)) return { proof: null, rejection: null };
  let data;
  try {
    data = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (err) {
    return {
      proof: null,
      rejection: reject(BENCHMARK_ARTEFACT, [`the artefact is not valid JSON (${err.message})`]),
    };
  }

  const corpusRows = Number(data?.corpus?.corpusRows ?? 0);
  if (corpusRows < ANN_PLAN_CORPUS_THRESHOLD) return { proof: null, rejection: null };

  const checks = [];
  // 1 — the evidence-acceptance rule (TDD §9.3.4 G-3).
  if (data?.gates?.passed !== true) {
    checks.push(`gates.passed !== true (measured ${JSON.stringify(data?.gates?.passed)})`);
  }
  if (data?.provisional === true) {
    checks.push('provisional === true (an interim artefact is engineering data only)');
  }
  if (Number(data?.staleRows ?? 0) !== 0) {
    checks.push(`staleRows !== 0 (measured ${data?.staleRows})`);
  }
  // 2 — the M4 schema (the legacy flat `explain` is rejected).
  const ann = data?.explain?.ann;
  const exact = data?.explain?.exact;
  if (!ann || typeof ann.usesIndex !== 'boolean') {
    checks.push('explain.ann.usesIndex is missing (the M4 schema is required)');
  }
  if (!exact || typeof exact.usesSeqScan !== 'boolean') {
    checks.push('explain.exact.usesSeqScan is missing (the M4 schema is required)');
  }
  if (checks.length > 0) return { proof: null, rejection: reject(BENCHMARK_ARTEFACT, checks) };

  return {
    proof: {
      file: BENCHMARK_ARTEFACT,
      corpusRows,
      usesIndex: ann.usesIndex,
      usesSeqScan: exact.usesSeqScan,
      measuredAt: data?.measuredAt ?? null,
    },
    rejection: null,
  };
}

/** The V-7 verdict of the verification report. */
export function evaluateV7(explainPlan, searchableRows) {
  const { proof, rejection } = readBenchmarkPlanProof();
  return evaluateAnnPlan(explainPlan, searchableRows, proof, rejection);
}
