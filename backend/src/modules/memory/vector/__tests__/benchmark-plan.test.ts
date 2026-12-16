/**
 * The plan flags of the benchmark/verify harness — SA4E-467 unit tests.
 *
 * G-5 (TDD v3.0) — the V-7 proof is about the **ANN (HNSW) index**, not about
 * "an index": the production query JOINs `knowledge_entries`, so its plan can
 * contain the join's btree `Index Scan on knowledge_vectors` even when the
 * HNSW is NOT used. A loose "any index scan" test turns that plan into a
 * false PASS — the very defect F2/F3 fixed on the read side.
 */
import { describe, it, expect } from 'vitest';
import {
  collectIndexNames,
  formatPlan,
  planFlags,
} from '../../../../../scripts/kb-vector-store/lib/benchmark/benchmark-explain.mjs';

/** A plan JSON with the HNSW index (the ANN arm). */
const ANN_PLAN_JSON = [{
  Plan: {
    'Node Type': 'Limit',
    Plans: [{
      'Node Type': 'Index Scan',
      'Index Name': 'idx_kv_embedding_hnsw',
      'Relation Name': 'knowledge_vectors',
    }],
  },
  'Execution Time': 1.784,
}];

/** A plan JSON with the join's btree only (the HNSW is NOT used). */
const BTREE_PLAN_JSON = [{
  Plan: {
    'Node Type': 'Limit',
    Plans: [{
      'Node Type': 'Nested Loop',
      Plans: [
        { 'Node Type': 'Index Scan', 'Index Name': 'idx_kv_entry', 'Relation Name': 'knowledge_vectors' },
        { 'Node Type': 'Index Scan', 'Index Name': 'knowledge_entries_pkey', 'Relation Name': 'knowledge_entries' },
      ],
    }],
  },
  'Execution Time': 0.704,
}];

describe('SA4E-467 the plan flags (G-5 — the ANN index, not "any index")', () => {
  it('publishes the index name in the readable plan', () => {
    const plan = formatPlan(ANN_PLAN_JSON);
    expect(plan).toContain('Index Scan using idx_kv_embedding_hnsw');
    expect(plan).toContain('on knowledge_vectors');
  });

  it('collects the index names of the plan tree', () => {
    expect(collectIndexNames(ANN_PLAN_JSON)).toEqual(['idx_kv_embedding_hnsw']);
    expect(collectIndexNames(BTREE_PLAN_JSON)).toEqual(['idx_kv_entry', 'knowledge_entries_pkey']);
  });

  it('usesIndex is TRUE only when the ANN (HNSW) index is in the plan', () => {
    expect(planFlags(ANN_PLAN_JSON).usesIndex).toBe(true);
    expect(planFlags(BTREE_PLAN_JSON).usesIndex).toBe(false);
  });

  it('the loose proxy is published separately (the join btree is an index scan)', () => {
    expect(planFlags(BTREE_PLAN_JSON).usesAnyIndexScan).toBe(true);
    expect(planFlags(ANN_PLAN_JSON).usesAnyIndexScan).toBe(true);
  });

  it('the sequential scan is detected (the exact arm)', () => {
    const seq = [{ Plan: { 'Node Type': 'Seq Scan', 'Relation Name': 'knowledge_vectors' } }];
    const flags = planFlags(seq);
    expect(flags.usesSeqScan).toBe(true);
    expect(flags.usesIndex).toBe(false);
  });
});
