/**
 * The ANN plan evidence of the verification list — SA4E-467 unit tests.
 *
 * TDD §4.8.3 defines V-7 on the **≥10k corpus**. On a small corpus the
 * planner legitimately prefers a sequential scan ⇒ the check must not fail
 * there (the false failure that made `kb:vector:verify` exit 1).
 */
import { describe, it, expect } from 'vitest';
import {
  ANN_INDEX_NAME,
  ANN_INDEX_NAMES,
  ANN_PLAN_CORPUS_THRESHOLD,
  evaluateAnnPlan,
  indexNamesFromPlan,
  isAnnIndexName,
  looksLikeAnnIndexName,
  planUsesAnnIndex,
  planUsesAnyIndexScan,
  V7_PROOF_INVALID_CODE,
} from '../ann-plan-evidence.js';

const INDEX_PLAN = 'Limit -> Index Scan using idx_kv_embedding_hnsw on knowledge_vectors';
const SEQ_PLAN = 'Limit -> Sort -> Seq Scan on knowledge_vectors';
// G-5 — the plan of the production query (the JOIN included) can contain the
// join's btree index scan even when the HNSW is NOT used.
const BTREE_PLAN = 'Limit -> Nested Loop -> Index Scan using idx_kv_entry on knowledge_vectors';

describe('SA4E-467 the V-7 plan evaluation', () => {
  it('recognises the ANN index scan', () => {
    expect(planUsesAnnIndex(INDEX_PLAN)).toBe(true);
    expect(planUsesAnnIndex(SEQ_PLAN)).toBe(false);
  });

  it('G-5 — a btree index scan is NOT a proof that the ANN index is used', () => {
    expect(planUsesAnnIndex(BTREE_PLAN)).toBe(false);
    // the loose proxy is still true — it is published for transparency only
    expect(planUsesAnyIndexScan(BTREE_PLAN)).toBe(true);
  });

  it('G-5 — the index names of the plan are readable and the ANN one is named', () => {
    expect(indexNamesFromPlan(INDEX_PLAN)).toEqual([ANN_INDEX_NAME]);
    expect(indexNamesFromPlan(BTREE_PLAN)).toEqual(['idx_kv_entry']);
    expect(isAnnIndexName(ANN_INDEX_NAME)).toBe(true);
    expect(isAnnIndexName('idx_kv_entry')).toBe(false);
  });

  it('G-5 — a ≥10k corpus whose plan only uses the join btree FAILS V-7', () => {
    const verdict = evaluateAnnPlan(BTREE_PLAN, 14_010, null);
    expect(verdict.passed).toBe(false);
    expect(verdict.actual).toBe('seq scan');
  });

  it('fails on a ≥10k corpus whose plan is a sequential scan', () => {
    const verdict = evaluateAnnPlan(SEQ_PLAN, 14_010, null);
    expect(verdict.passed).toBe(false);
    expect(verdict.actual).toBe('seq scan');
    expect(verdict.threshold).toBe(ANN_PLAN_CORPUS_THRESHOLD);
  });

  it('passes on a ≥10k corpus whose plan uses the HNSW index', () => {
    const verdict = evaluateAnnPlan(INDEX_PLAN, 14_010, null);
    expect(verdict.passed).toBe(true);
    expect(verdict.actual).toBe('index scan');
  });

  it('does NOT fail on a small corpus (the planner prefers the seq scan there)', () => {
    const verdict = evaluateAnnPlan(SEQ_PLAN, 2_010, null);
    // F-10 — no admissible ≥10k proof ⇒ V-7 is NOT MEASURED (`null`): it is
    // NEITHER a pass NOR a failure (it never passes by default).
    expect(verdict.passed).toBeNull();
    expect(verdict.actual).toContain('not measured');
    expect(verdict.actual).toContain('2010');
  });

  it('uses the ≥10k benchmark proof when the corpus is small', () => {
    const proof = {
      file: 'kb-vector-benchmark-apply.report.json',
      corpusRows: 14_010,
      usesIndex: true,
      usesSeqScan: true,
    };
    const verdict = evaluateAnnPlan(SEQ_PLAN, 2_010, proof);
    expect(verdict.passed).toBe(true);
    expect(verdict.actual).toContain('index scan');
    expect(verdict.benchmarkProof).toEqual(proof);
  });

  it('fails when the ≥10k benchmark proof shows a sequential scan', () => {
    const verdict = evaluateAnnPlan(INDEX_PLAN, 2_010, {
      file: 'kb-vector-benchmark-apply.report.json',
      corpusRows: 14_010,
      usesIndex: false,
      usesSeqScan: true,
    });
    expect(verdict.passed).toBe(false);
  });

  it('G-3 — fails when the exact arm of the proof was NOT a sequential scan', () => {
    const verdict = evaluateAnnPlan(SEQ_PLAN, 2_010, {
      file: 'kb-vector-benchmark-apply.report.json',
      corpusRows: 14_010,
      usesIndex: true,
      usesSeqScan: false,
    });
    expect(verdict.passed).toBe(false);
  });

  it('G-3 — publishes the rejection of an inadmissible artefact (never a silent pass)', () => {
    const rejection = {
      code: V7_PROOF_INVALID_CODE,
      file: 'kb-vector-benchmark-apply.report.json',
      reason: 'staleRows !== 0 (measured 581)',
      checks: ['staleRows !== 0 (measured 581)'],
    };
    const verdict = evaluateAnnPlan(SEQ_PLAN, 2_010, null, rejection);
    // F-10 — a REJECTED artefact is "not measured" (`null`), never a pass.
    expect(verdict.passed).toBeNull();
    expect(verdict.benchmarkProof).toBeNull();
    expect(verdict.proofRejection).toEqual(rejection);
    expect(verdict.actual).toContain(V7_PROOF_INVALID_CODE);
    expect(verdict.actual).toContain('REJECTED');
  });
});

describe('SA4E-467 M1 — the EXACT-NAME whitelist of the ANN indexes', () => {
  it('a btree index whose name merely contains "hnsw" is NOT an ANN index', () => {
    expect(isAnnIndexName('idx_kv_hnsw_backup')).toBe(false);
    // the HEURISTIC still matches it — it is published, never decisive
    expect(looksLikeAnnIndexName('idx_kv_hnsw_backup')).toBe(true);
  });

  it('the IVFFlat fallback of §4.3 IS an ANN index', () => {
    expect(isAnnIndexName('idx_kv_embedding_ivfflat')).toBe(true);
    expect(ANN_INDEX_NAMES).toContain('idx_kv_embedding_ivfflat');
  });

  it('the HNSW index IS an ANN index (the default one)', () => {
    expect(isAnnIndexName('idx_kv_embedding_hnsw')).toBe(true);
    expect(ANN_INDEX_NAME).toBe('idx_kv_embedding_hnsw');
  });
});
