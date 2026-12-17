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

/**
 * S-6 — resolve the artefact the V-7 reader reads.
 *
 * The order is normative (TDD §4.8.3 V-7):
 *   (1) the env override `KB_VECTOR_V7_ARTIFACT` (an absolute path, or a path
 *       relative to `KB_VECTOR_EVIDENCE_DIR`) — the ONLY way to point the
 *       reader at a run-labelled file;
 *   (2) the canonical name `kb-vector-benchmark-apply.report.json`;
 *   (3) otherwise ⇒ V-7 is NOT MEASURED (never a default pass).
 *
 * The RESOLVED path is published (`v7.artifactPath`) ⇒ a reader can always
 * tell WHICH file produced the proof.
 */
export function resolveV7Artifact(env = process.env) {
  const override = (env.KB_VECTOR_V7_ARTIFACT ?? '').trim();
  if (override) {
    const resolved = path.isAbsolute(override)
      ? override
      : path.resolve(EVIDENCE_DIR, override);
    return { path: resolved, source: 'KB_VECTOR_V7_ARTIFACT' };
  }
  return { path: path.join(EVIDENCE_DIR, BENCHMARK_ARTEFACT), source: 'canonical' };
}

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
 * Returns `{ proof, rejection, artifactPath }` — the proof is non-null ONLY
 * when the artefact is admissible (the M4 schema + the evidence-acceptance
 * rule). The artefact is READ-ONLY here — the verifier never writes the corpus.
 */
export function readBenchmarkPlanProof(env = process.env) {
  const resolved = resolveV7Artifact(env);
  const file = resolved.path;
  if (!fs.existsSync(file)) return { proof: null, rejection: null, artifactPath: null };
  let data;
  try {
    data = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (err) {
    return {
      proof: null,
      rejection: reject(BENCHMARK_ARTEFACT, [`the artefact is not valid JSON (${err.message})`]),
      artifactPath: file,
    };
  }

  const corpusRows = Number(data?.corpus?.corpusRows ?? 0);
  if (corpusRows < ANN_PLAN_CORPUS_THRESHOLD) {
    return { proof: null, rejection: null, artifactPath: file };
  }

  const checks = [];
  // 1 — the evidence-acceptance rule (TDD §9.3.4 G-3).
  if (data?.gates?.passed !== true) {
    checks.push(`gates.passed !== true (measured ${JSON.stringify(data?.gates?.passed)})`);
  }
  // M2 — the reader is STRICT: `provisional !== false` is a rejection. The
  // shipped code tested `provisional === true` ⇒ an ABSENT (`undefined`) or
  // any other truthy value slipped through as an accepted proof.
  if (data?.provisional !== false) {
    checks.push(`provisional !== false (measured ${JSON.stringify(data?.provisional)}) `
      + '— only a final (non-provisional) artefact is admissible');
  }
  // M2 — `staleRows` MUST be PRESENT and `=== 0`. The shipped code coerced an
  // absent value to 0 ⇒ an artefact that never measured the stale rows was
  // accepted as a clean proof.
  if (!Object.prototype.hasOwnProperty.call(data ?? {}, 'staleRows')) {
    checks.push('staleRows is absent — it MUST be measured and present');
  } else if (data.staleRows !== 0) {
    checks.push(`staleRows !== 0 (measured ${JSON.stringify(data.staleRows)})`);
  }
  // M2 — when the artefact carries the seeded-row count, it MUST be a number
  // (a string / null would make the corpus-size comparison meaningless).
  if (data?.corpus?.seededRows !== undefined && typeof data.corpus.seededRows !== 'number') {
    checks.push(`corpus.seededRows is not a number (measured ${JSON.stringify(data.corpus.seededRows)})`);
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
  if (checks.length > 0) {
    return { proof: null, rejection: reject(BENCHMARK_ARTEFACT, checks), artifactPath: file };
  }

  return {
    proof: {
      file: BENCHMARK_ARTEFACT,
      corpusRows,
      usesIndex: ann.usesIndex,
      usesSeqScan: exact.usesSeqScan,
      measuredAt: data?.measuredAt ?? null,
    },
    rejection: null,
    artifactPath: file,
  };
}

/** The V-7 verdict of the verification report. */
export function evaluateV7(explainPlan, searchableRows, env = process.env) {
  const { proof, rejection, artifactPath } = readBenchmarkPlanProof(env);
  return evaluateAnnPlan(explainPlan, searchableRows, proof, rejection, artifactPath);
}
