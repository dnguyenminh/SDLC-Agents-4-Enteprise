/**
 * F-10 (MAJOR) + F-11 + F-12 — the V-7 verdict of the verification list.
 *
 * SA4E-467 batch 5 (TA review of batch 4).
 *
 *   - F-10: with NO admissible ≥10k proof the verdict was `passed: true` ⇒ a
 *     check that was NOT MEASURED was published as a PASS ⇒ a FALSE GREEN
 *     (TDD §4.8.3 V-7 clause (iii) + S-6: "otherwise ⇒ V-7 is NOT MEASURED
 *     — it never passes by default"). The verdict is now `null` and the row
 *     lands in `notMeasured[]`.
 *   - F-11: the heuristic index names were documented as "published for
 *     transparency" but NO report published them ⇒ they are published now
 *     (with an explicit label) and they NEVER decide the verdict.
 *   - F-12: the artefact contract names the resolved path `v7.artifactPath`
 *     (TDD S-6) ⇒ the report publishes a `v7` block with it (the
 *     `explainVerdict` block is kept for the existing consumers).
 */
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  ANN_PLAN_CORPUS_THRESHOLD,
  HEURISTIC_LABEL,
  evaluateAnnPlan,
} from '../ann-plan-evidence.js';
import {
  failedCheckIds,
  notMeasuredCheckIds,
} from '../../../../../scripts/kb-vector-store/lib/verify/verify-checks.mjs';
import {
  evaluateV7,
  readBenchmarkPlanProof,
} from '../../../../../scripts/kb-vector-store/lib/verify/verify-explain.mjs';

const INDEX_PLAN = 'Limit -> Index Scan using idx_kv_embedding_hnsw on knowledge_vectors';
const SEQ_PLAN = 'Limit -> Sort -> Seq Scan on knowledge_vectors';
const HEURISTIC_PLAN = 'Limit -> Index Scan using idx_kv_hnsw_backup on knowledge_vectors';

/** Write a benchmark artefact into a temp directory and return its path. */
function writeArtefact(name: string, content: unknown): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sa4e-467-v7-'));
  const file = path.join(dir, name);
  fs.writeFileSync(file, JSON.stringify(content), 'utf8');
  return file;
}

/** An admissible ≥10k artefact (the M4 shape + the acceptance rule). */
function validArtefact(overrides: Record<string, unknown> = {}) {
  return {
    corpus: { corpusRows: 14_010, seededRows: 14_010 },
    gates: { passed: true },
    provisional: false,
    staleRows: 0,
    explain: { ann: { usesIndex: true }, exact: { usesSeqScan: true } },
    ...overrides,
  };
}

describe('SA4E-467 F-10 — V-7 is NEVER a default pass', () => {
  it('no artefact at all ⇒ `passed === null` (NOT `true`)', () => {
    const verdict = evaluateAnnPlan(SEQ_PLAN, 2_010, null);
    expect(verdict.passed).toBeNull();
    expect(verdict.actual).toContain('not measured');
  });

  it('a REJECTED artefact ⇒ `passed === null` (NOT `true`)', () => {
    const rejection = {
      code: 'KB_VECTOR_V7_PROOF_INVALID',
      file: 'kb-vector-benchmark-apply.report.json',
      reason: 'staleRows !== 0 (measured 581)',
      checks: ['staleRows !== 0 (measured 581)'],
    };
    const verdict = evaluateAnnPlan(SEQ_PLAN, 2_010, null, rejection);
    expect(verdict.passed).toBeNull();
    expect(verdict.actual).toContain('REJECTED');
  });

  it('the row lands in `notMeasured[]` and NOT in `failed[]`', () => {
    const checks = [{ id: 'V-7', passed: null }, { id: 'V-2', passed: true }];
    expect(notMeasuredCheckIds(checks)).toContain('V-7');
    expect(failedCheckIds(checks)).not.toContain('V-7');
  });

  it('an admissible ≥10k artefact ⇒ `passed === true` (no regression)', () => {
    const file = writeArtefact('kb-vector-benchmark-apply.report.json', validArtefact());
    const env = { KB_VECTOR_V7_ARTIFACT: file };
    const proof = readBenchmarkPlanProof(env);
    expect(proof.proof).not.toBeNull();
    const verdict = evaluateV7(SEQ_PLAN, 2_010, env);
    expect(verdict.passed).toBe(true);
  });

  it('an admissible artefact whose ANN arm used a Seq Scan ⇒ `passed === false`', () => {
    const file = writeArtefact('kb-vector-benchmark-apply.report.json', validArtefact({
      explain: { ann: { usesIndex: false }, exact: { usesSeqScan: true } },
    }));
    const env = { KB_VECTOR_V7_ARTIFACT: file };
    const verdict = evaluateV7(SEQ_PLAN, 2_010, env);
    expect(verdict.passed).toBe(false);
  });
});

describe('SA4E-467 F-11 — the heuristic is PUBLISHED and NEVER decisive', () => {
  it('the heuristic names are published WITH their label', () => {
    const verdict = evaluateAnnPlan(HEURISTIC_PLAN, 2_010, null);
    expect(verdict.looksLikeAnn).toEqual(['idx_kv_hnsw_backup']);
    expect(verdict.usesAnyIndexScan).toBe(true);
    expect(verdict.heuristicLabel).toBe(HEURISTIC_LABEL);
  });

  it('a heuristic match does NOT change the verdict of V-7', () => {
    const heuristic = evaluateAnnPlan(HEURISTIC_PLAN, 2_010, null);
    const seq = evaluateAnnPlan(SEQ_PLAN, 2_010, null);
    expect(heuristic.passed).toBe(seq.passed);
    expect(heuristic.passed).toBeNull();
  });

  it('the heuristic NEVER decides a ≥10k verdict either', () => {
    const verdict = evaluateAnnPlan(HEURISTIC_PLAN, 14_010, null);
    expect(verdict.passed).toBe(false);
  });
});

describe('SA4E-467 F-12 — the `v7` block of the artefact contract', () => {
  it('the resolved path is published under `v7.artifactPath`', () => {
    const file = writeArtefact('kb-vector-benchmark-apply.report.json', validArtefact());
    const env = { KB_VECTOR_V7_ARTIFACT: file };
    const verdict = evaluateV7(SEQ_PLAN, 2_010, env);
    const v7 = {
      artifactPath: verdict.artifactPath,
      proofRejection: verdict.proofRejection,
      benchmarkProof: verdict.benchmarkProof,
      passed: verdict.passed,
      actual: verdict.actual,
    };
    expect(v7.artifactPath).toBe(verdict.artifactPath);
    expect(v7.artifactPath).toBe(file);
    expect(v7.passed).toBe(true);
  });

  it('the threshold of the TDD is unchanged', () => {
    expect(ANN_PLAN_CORPUS_THRESHOLD).toBe(10_000);
  });
});
