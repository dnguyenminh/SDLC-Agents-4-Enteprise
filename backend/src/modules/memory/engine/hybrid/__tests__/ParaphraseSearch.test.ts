/**
 * SA4E-461 Wave 2 — paraphrase before/after test (AC2.1, TDD §7.2).
 *
 * The automated BEFORE (FTS-only baseline — the shipped legacy path) vs
 * AFTER (hybrid 3-leg RRF) run on the Vietnamese paraphrase question set:
 * a question WITHOUT keyword overlap with its target entry must still find
 * it once the vector leg joins. The transcript below is the AC2.1 evidence
 * input (QA captures the official run on the UAT corpus).
 */
import { describe, it, expect, beforeAll } from 'vitest';
import type { TestContext } from 'vitest';
import { MemoryEngine } from '../../core.js';
import { HybridSearchService } from '../HybridSearchService.js';
import { EmbeddingService } from '../../../../../engine/parsers/embedding/EmbeddingService.js';
import { HASH_BACKEND_MODEL } from '../../../vector/provenance.js';
import { RECALL_QUESTIONS, seedRecallCorpus } from './recall-fixtures.js';

const SCOPE = { userId: 'paraphrase-search', projectId: 'proj-recall' };
const NO_ONNX_REASON =
  'the ONNX embedding model is unavailable (hash fallback active) — the '
  + 'paraphrase comparison would be meaningless (SA4E-461 / AC2.1: skip, never a silent pass)';

describe('SA4E-461 IT — ParaphraseSearch before/after (AC2.1)', () => {
  let transcript: string[] = [];
  let noOnnx = false;
  let baselineHits = 0;
  let hybridHits = 0;

  beforeAll(async () => {
    const embedder = EmbeddingService.getInstance();
    // Guard FIRST: the real ONNX model must be active — the corpus seeding
    // embeds with the same model (hash space would poison the comparison).
    const probe = await embedder.generateEmbeddingDetailed('kiểm tra model');
    if (probe.modelId === HASH_BACKEND_MODEL) {
      noOnnx = true;
      return;
    }
    const { db } = await seedRecallCorpus();
    const service = new HybridSearchService({ db, engine: new MemoryEngine(db), embedder });
    const engine = new MemoryEngine(db);
    transcript = ['[SA4E-461 AC2.1 — paraphrase before/after transcript]',
      'question (truncated)                 | BEFORE(FTS) | AFTER(hybrid)'];
    for (const q of RECALL_QUESTIONS) {
      const before = (await engine.search(q.question, 10)).map((r) => r.entry.id);
      const after = (await service.search({ query: q.question, scopeCtx: SCOPE, limit: 10 }))
        .results.map((r) => r.entry.id);
      const beforeHit = before.includes(q.goldEntryId) ? 'HIT ' : 'miss';
      const afterHit = after.includes(q.goldEntryId) ? 'HIT ' : 'miss';
      if (beforeHit === 'HIT ') baselineHits++;
      if (afterHit === 'HIT ') hybridHits++;
      transcript.push(`${q.question.slice(0, 38).padEnd(38)} | ${beforeHit.padEnd(11)} | ${afterHit}`);
    }
    transcript.push(`totals — BEFORE: ${baselineHits}/${RECALL_QUESTIONS.length}, AFTER: ${hybridHits}/${RECALL_QUESTIONS.length}`);
    await db.disconnect();
  }, 120_000); // ONNX model load + 24 corpus embeddings + 22×2 searches — the 10s default hookTimeout is too tight under parallel load.

  it('UT-PS-01: the comparison runs on the real ONNX model', (ctx: TestContext) => {
    if (noOnnx) ctx.skip(NO_ONNX_REASON);
    expect(transcript.length).toBeGreaterThan(1);
  });

  it('UT-PS-02: AFTER (hybrid) finds at least as many paraphrase questions as BEFORE (FTS)', (ctx: TestContext) => {
    if (noOnnx) ctx.skip(NO_ONNX_REASON);
    expect(hybridHits).toBeGreaterThanOrEqual(baselineHits);
  });

  it('UT-PS-03: the transcript is printed for the evidence capture', (ctx: TestContext) => {
    if (noOnnx) ctx.skip(NO_ONNX_REASON);
    // eslint-disable-next-line no-console
    console.log(transcript.join('\n'));
    expect(transcript[transcript.length - 1]).toContain('totals');
  });
});
