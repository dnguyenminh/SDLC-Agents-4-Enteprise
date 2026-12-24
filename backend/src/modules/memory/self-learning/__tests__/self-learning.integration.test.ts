/**
 * SA4E-474 integration + E2E (fake LLM, SQLite) — the whole loop:
 * question -> cited answer (citations rows) -> quality_scores -> kb_promotion_queue PENDING ->
 * admin approve/reject (+cooldown) ; plus mem_outcome -> score + ranking, junk filter, masking, flag off.
 * AC map: H.1 citations rows + fake rejected, H.2 scores vary, H.3 queue + approve, H.4 cooldown + junk,
 * H.5 outcome -> score + ranking, H.6 counters, H.7 masking, flag-off = no self-learning writes.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import type { SqliteAdapter } from '../../../../database/adapters/SqliteAdapter.js';
import { setKbRagForTest } from '../../../../config/kb-rag/kb-rag-store.js';
import { GenerationService } from '../../generation/GenerationService.js';
import { PROJECT, fakeLlm, segment } from '../../generation/__tests__/gen-fixtures.js';
import { ScopePromotionService } from '../../promotion/service.js';
import { handleOutcome } from '../../dispatchers/evolution.js';
import { CompositeScorer } from '../../evolution/CompositeScorer.js';
import { getSelfLearningStats } from '../SelfLearningStats.js';
import type { KnowledgeEntry } from '../../models.js';
import { logger, makeLearningDb, seedOldEntry } from './self-learning.fixtures.js';

let db: SqliteAdapter;
let entryId: number;
const ask = (svc: GenerationService, query: string, seg = segment(entryId)) =>
  svc.generate({ query, projectId: PROJECT, actor: 'u1', segments: [seg] });
const engineOf = (a: SqliteAdapter) => ({ getAdapter: () => a }) as never;

beforeEach(async () => {
  setKbRagForTest({ selfLearningEnabled: 'true' });
  db = await makeLearningDb();
  entryId = await seedOldEntry(db);
});
afterEach(() => setKbRagForTest(null));

describe('answer -> citations -> score -> promotion candidate (H.1-H.3, H.6)', () => {
  it('one cited answer writes a real citation row and a fabricated citation writes none (H.1)', async () => {
    const real = new GenerationService({ db, llm: fakeLlm({ sufficient: true, entryId }) });
    const res = await ask(real, 'What is the generation cache TTL?');
    expect(res.success).toBe(true);
    const rows = await db.allAsync<{ entry_id: number; context: string }>('SELECT entry_id, context FROM citations');
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ entry_id: entryId, context: 'docs/cache.md#TTL, chunk 1' });
    const fake = new GenerationService({ db, llm: fakeLlm({ sufficient: true, entryId: 99999 }) });
    await ask(fake, 'Tell me the cache ttl please');
    expect(await db.allAsync('SELECT 1 FROM citations')).toHaveLength(1);
  });

  it('cited answers score the entry and two citing answers queue it PENDING (H.2, H.3, H.6)', async () => {
    const svc = new GenerationService({ db, llm: fakeLlm({ sufficient: true, entryId }) });
    await ask(svc, 'What is the generation cache TTL?');
    expect(await db.allAsync('SELECT 1 FROM kb_promotion_queue')).toHaveLength(0); // 1 citation: not enough criteria
    await ask(svc, 'Tell me the cache ttl please');
    const q = await db.allAsync<{ status: string; entry_id: number; reason: string }>('SELECT * FROM kb_promotion_queue');
    expect(q).toHaveLength(1);
    expect(q[0]).toMatchObject({ status: 'PENDING', entry_id: entryId });
    const score = await db.getAsync<{ total_score: number }>('SELECT total_score FROM quality_scores WHERE entry_id = ?', [entryId]);
    expect(score!.total_score).toBeGreaterThan(0);
    expect(await getSelfLearningStats(db)).toMatchObject({ citationsRecorded: 2, entriesScored: 1, promotionCandidates: 1 });
  });

  it('admin approve moves USER -> PROJECT; reject sets a cooldown the next scan honours (H.3, H.4)', async () => {
    const svc = new GenerationService({ db, llm: fakeLlm({ sufficient: true, entryId }) });
    await ask(svc, 'What is the generation cache TTL?');
    await ask(svc, 'Tell me the cache ttl please');
    const promo = new ScopePromotionService(db, logger);
    expect(await promo.approve(entryId, 'admin', 'looks right')).toBe(true);
    expect((await db.getAsync<{ scope: string }>('SELECT scope FROM knowledge_entries WHERE id = ?', [entryId]))!.scope).toBe('PROJECT');
    expect((await db.getAsync<{ status: string }>('SELECT status FROM kb_promotion_queue'))!.status).toBe('APPROVED');
  });

  it('a rejected candidate is not re-proposed during cooldown but is after it expires (H.4)', async () => {
    const svc = new GenerationService({ db, llm: fakeLlm({ sufficient: true, entryId }) });
    await ask(svc, 'What is the generation cache TTL?');
    await ask(svc, 'Tell me the cache ttl please');
    const promo = new ScopePromotionService(db, logger);
    expect(await promo.reject(entryId, 'admin', 'not now', 7)).toBe(true);
    expect(await promo.scanForPromotionCandidates()).toHaveLength(0);
    await db.runAsync("UPDATE kb_promotion_queue SET cooldown_until = ?", [new Date(Date.now() - 1000).toISOString()]);
    expect(await promo.scanForPromotionCandidates()).toHaveLength(1);
  });

  it('junk (blank summary or quality under the floor) never enters the queue (H.4)', async () => {
    const junk = await seedOldEntry(db, 'x', '');
    const low = await seedOldEntry(db, 'y');
    for (const id of [junk, low]) await db.runAsync('INSERT INTO citations (entry_id, cited_by) VALUES (?, ?), (?, ?)', [id, 'a1', id, 'a2']);
    await db.runAsync('UPDATE knowledge_entries SET quality_score = 5 WHERE id = ?', [low]);
    const ids = (await new ScopePromotionService(db, logger).scanForPromotionCandidates()).map((c) => c.entryId);
    expect(ids).not.toContain(junk);
    expect(ids).not.toContain(low);
  });

  it('flag off: citations are still written but no score and no queue row (guard)', async () => {
    setKbRagForTest({ selfLearningEnabled: 'false' });
    const svc = new GenerationService({ db, llm: fakeLlm({ sufficient: true, entryId }) });
    await ask(svc, 'What is the generation cache TTL?');
    await ask(svc, 'Tell me the cache ttl please');
    expect(await db.allAsync('SELECT 1 FROM citations')).toHaveLength(2);
    expect(await db.allAsync('SELECT 1 FROM quality_scores')).toHaveLength(0);
    expect(await db.allAsync('SELECT 1 FROM kb_promotion_queue')).toHaveLength(0);
  });
});

describe('mem_outcome -> score + composite ranking (H.5)', () => {
  it('outcomes change the quality score and the ranking position of the same entry', async () => {
    const other = await seedOldEntry(db);
    const scorer = new CompositeScorer(db);
    const rank = async () => {
      await scorer.prime([entryId, other]);
      const row = async (id: number) => (await db.getAsync<KnowledgeEntry>('SELECT * FROM knowledge_entries WHERE id = ?', [id]))!;
      return { a: scorer.computeCompositeScore(await row(entryId), 1).score, b: scorer.computeCompositeScore(await row(other), 1).score };
    };
    const before = await rank();
    expect(before.a).toBeCloseTo(before.b, 6);
    for (const o of ['fail', 'fail']) await handleOutcome(engineOf(db), { entry_id: entryId, outcome: o });
    const res = JSON.parse(await handleOutcome(engineOf(db), { entry_id: other, outcome: 'success' }));
    expect(res.self_learning).toMatchObject({ enabled: true, scored: 1 });
    await handleOutcome(engineOf(db), { entry_id: other, outcome: 'success' });
    const after = await rank();
    expect(after.b).toBeGreaterThan(after.a); // ranking position flipped
    const scores = await db.allAsync<{ entry_id: number; total_score: number }>('SELECT entry_id, total_score FROM quality_scores');
    const s = (id: number) => scores.find((r) => r.entry_id === id)!.total_score;
    expect(s(other)).toBeGreaterThan(s(entryId));
  });
});

describe('masking (H.7)', () => {
  it('no PII/secret reaches citations.context, kb_promotion_queue.review_comment or reason', async () => {
    const pii = { ...segment(entryId), source: { source_file: 'docs/jane.doe@example.com.md', page_or_heading: 'TTL', chunk_id: 1, entry_id: entryId } };
    const svc = new GenerationService({ db, llm: fakeLlm({ sufficient: true, entryId }) });
    await ask(svc, 'What is the generation cache TTL?', pii);
    await ask(svc, 'Tell me the cache ttl please', pii);
    const promo = new ScopePromotionService(db, logger);
    await promo.approve(entryId, 'admin', 'call jane.doe@example.com or use password=hunter2secret');
    expect(await db.allAsync('SELECT 1 FROM citations')).toHaveLength(2); // rows exist, so the assertions below are not vacuous
    const dump = JSON.stringify([
      await db.allAsync('SELECT context FROM citations'),
      await db.allAsync('SELECT reason, review_comment FROM kb_promotion_queue'),
      await db.allAsync('SELECT dimensions FROM quality_scores'),
    ]);
    expect(dump).not.toContain('jane.doe@example.com');
    expect(dump).not.toContain('hunter2secret');
  });
});
