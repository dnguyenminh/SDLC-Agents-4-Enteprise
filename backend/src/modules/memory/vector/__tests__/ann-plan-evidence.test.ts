/**
 * The ANN plan evidence of the verification list — SA4E-467 unit tests.
 *
 * TDD §4.8.3 defines V-7 on the **≥10k corpus**. On a small corpus the
 * planner legitimately prefers a sequential scan ⇒ the check must not fail
 * there (the false failure that made `kb:vector:verify` exit 1).
 */
import { describe, it, expect } from 'vitest';
import {
  ANN_PLAN_CORPUS_THRESHOLD,
  evaluateAnnPlan,
  planUsesAnnIndex,
} from '../ann-plan-evidence.js';

const INDEX_PLAN = 'Limit -> Index Scan using idx_kv_embedding_hnsw on knowledge_vectors';
const SEQ_PLAN = 'Limit -> Sort -> Seq Scan on knowledge_vectors';

describe('SA4E-467 the V-7 plan evaluation', () => {
  it('recognises the ANN index scan', () => {
    expect(planUsesAnnIndex(INDEX_PLAN)).toBe(true);
    expect(planUsesAnnIndex(SEQ_PLAN)).toBe(false);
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
    expect(verdict.passed).toBe(true);
    expect(verdict.actual).toContain('not measured');
    expect(verdict.actual).toContain('2010');
  });

  it('uses the ≥10k benchmark proof when the corpus is small', () => {
    const proof = {
      file: 'kb-vector-benchmark-apply.report.json',
      corpusRows: 14_010,
      usesIndex: true,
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
    });
    expect(verdict.passed).toBe(false);
  });
});
