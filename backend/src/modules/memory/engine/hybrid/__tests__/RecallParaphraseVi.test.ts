/**
 * SA4E-461 Wave 2 — recall harness (AC2.11, TDD §7.3).
 *
 * Measures recall@10 / recall@5 of the HYBRID ranking against the FTS-only
 * baseline on the Vietnamese paraphrase question set (22 questions, gold
 * labels, minimal lexical overlap with the target entries).
 *
 * DEV scope: the harness + the MECHANISM invariants + the preliminary
 * numbers. The threshold gate (recall@10 >= 0.80, recall@5 >= 0.60,
 * delta >= +0.40, <= 4 misses — SM/QA approved) is the OFFICIAL QA run on
 * the UAT seed corpus; the numbers below are printed as a PRELIMINARY
 * report, never asserted as the gate.
 *
 * Skip guard: when the ONNX model is unavailable the EmbeddingService
 * degrades to the hash backend — the QueryEmbedGuard then refuses every
 * query (IC-41) and the recall metric would be meaningless, so the suite
 * SKIPS WITH A REASON (SA4E-467 U-20 pattern).
 */
import { describe, it, expect, beforeAll } from 'vitest';
import type { TestContext } from 'vitest';
import { MemoryEngine } from '../../core.js';
import { HybridSearchService } from '../HybridSearchService.js';
import { EmbeddingService } from '../../../../../engine/parsers/embedding/EmbeddingService.js';
import { HASH_BACKEND_MODEL } from '../../../vector/provenance.js';
import {
  RECALL_QUESTIONS, computeRecall, seedRecallCorpus, type RecallMetrics,
} from './recall-fixtures.js';

const SCOPE = { userId: 'recall-harness', projectId: 'proj-recall' };
const NO_ONNX_REASON =
  'the ONNX embedding model is unavailable (hash fallback active) — the '
  + 'recall metric would be meaningless (SA4E-461 / AC2.11: skip, never a silent pass)';

describe('SA4E-461 IT — RecallParaphraseVi harness (AC2.11)', () => {
  let metrics: RecallMetrics | null = null;
  let noOnnx = false;

  beforeAll(async () => {
    const embedder = EmbeddingService.getInstance();
    // Guard FIRST: the real ONNX model must be active — the corpus seeding
    // embeds with the same model (hash space would poison the metric).
    const probe = await embedder.generateEmbeddingDetailed('kiểm tra model');
    if (probe.modelId === HASH_BACKEND_MODEL) {
      noOnnx = true;
      return;
    }
    const { db } = await seedRecallCorpus();
    const service = new HybridSearchService({ db, engine: new MemoryEngine(db), embedder });
    const engine = new MemoryEngine(db);
    const rankedByQuestion = new Map<string, number[]>();
    const baselineByQuestion = new Map<string, number[]>();
    for (const q of RECALL_QUESTIONS) {
      const hybrid = await service.search({
        query: q.question, scopeCtx: SCOPE, limit: 10,
      });
      rankedByQuestion.set(q.question, hybrid.results.map((r) => r.entry.id));
      const baseline = await engine.search(q.question, 10);
      baselineByQuestion.set(q.question, baseline.map((r) => r.entry.id));
    }
    const at10 = computeRecall(RECALL_QUESTIONS, rankedByQuestion, 10);
    const at5 = computeRecall(RECALL_QUESTIONS, rankedByQuestion, 5);
    const base10 = computeRecall(RECALL_QUESTIONS, baselineByQuestion, 10);
    const base5 = computeRecall(RECALL_QUESTIONS, baselineByQuestion, 5);
    metrics = {
      total: RECALL_QUESTIONS.length,
      recallAt10: at10.recall, recallAt5: at5.recall,
      baselineRecallAt10: base10.recall, baselineRecallAt5: base5.recall,
      deltaAt10: at10.recall - base10.recall,
      misses: at10.misses, baselineMisses: base10.misses,
    };
    await db.disconnect();
  }, 120_000); // ONNX model load + 24 corpus embeddings + 22×2 searches — the 10s default hookTimeout is too tight under parallel load.

  it('UT-RCL-01: the harness runs on the real ONNX model (skip when unavailable)', (ctx: TestContext) => {
    if (noOnnx) ctx.skip(NO_ONNX_REASON);
    expect(metrics).not.toBeNull();
  });

  it('UT-RCL-02: MECHANISM — hybrid recall >= baseline recall (AC2.1 direction)', (ctx: TestContext) => {
    if (!metrics) ctx.skip(NO_ONNX_REASON);
    expect(metrics!.recallAt10).toBeGreaterThanOrEqual(metrics!.baselineRecallAt10);
    // The vector leg must contribute: hybrid recall is non-zero.
    expect(metrics!.recallAt10).toBeGreaterThan(0);
  });

  it('UT-RCL-03: PRELIMINARY threshold report (QA official run decides the gate)', (ctx: TestContext) => {
    if (!metrics) ctx.skip(NO_ONNX_REASON);
    const m = metrics!;
    // eslint-disable-next-line no-console
    console.log([
      '[SA4E-461 AC2.11 PRELIMINARY recall report — QA official run decides]',
      `  questions:        ${m.total}`,
      `  hybrid recall@10: ${m.recallAt10.toFixed(3)} (gate >= 0.80)`,
      `  hybrid recall@5:  ${m.recallAt5.toFixed(3)} (gate >= 0.60)`,
      `  baseline recall@10 (FTS-only): ${m.baselineRecallAt10.toFixed(3)}`,
      `  delta@10:         ${m.deltaAt10 >= 0 ? '+' : ''}${m.deltaAt10.toFixed(3)} (gate >= +0.40)`,
      `  misses@10:        ${m.misses.length} (gate <= 4)`,
      `  miss questions:   ${m.misses.map((q) => q.question.slice(0, 40)).join(' | ') || '(none)'}`,
    ].join('\n'));
    expect(m.total).toBe(22);
  });
});
