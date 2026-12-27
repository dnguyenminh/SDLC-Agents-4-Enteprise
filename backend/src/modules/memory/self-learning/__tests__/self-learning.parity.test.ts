/**
 * SA4E-474 AC-H.8 — SQLite/PostgreSQL parity of the write path (score upsert, counters, queue scan,
 * approve, reject + cooldown, outcome priming). PostgreSQL runs ONLY inside an isolated schema
 * `sa4e_pg_rt_<uuid>` on TEST_PG_URL (UAT/test stack, dropped CASCADE, never `public`); without it the
 * PG suite is skipped WITH a reason. The SQLite half of the same scenario always runs.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import type { DatabaseAdapter } from '../../../../database/adapters/DatabaseAdapter.js';
import { setupIsolatedPg, type IsolatedPgHarness } from '../../../../engine/db/__tests__/engine-runtime-pg.helpers.js';
import { setKbRagForTest } from '../../../../config/kb-rag/kb-rag-store.js';
import { ensurePromotionQueueTable } from '../../promotion/scan-queue.js';
import { ScopePromotionService } from '../../promotion/service.js';
import { OutcomeStrategy } from '../../evolution/strategies/OutcomeStrategy.js';
import { scoreEntry } from '../QualityScoreWriter.js';
import { getSelfLearningStats } from '../SelfLearningStats.js';
import { logger, makeLearningDb, seedOldEntry } from './self-learning.fixtures.js';

const PG_DDL = [
  `CREATE TABLE knowledge_entries (id SERIAL PRIMARY KEY, content TEXT, summary TEXT, type TEXT DEFAULT 'CONTEXT',
    scope TEXT NOT NULL DEFAULT 'USER', archived INTEGER NOT NULL DEFAULT 0, access_count INTEGER NOT NULL DEFAULT 0,
    quality_score INTEGER, confidence REAL NOT NULL DEFAULT 1.0, created_at TEXT NOT NULL, updated_at TEXT)`,
  `CREATE TABLE quality_scores (entry_id INTEGER PRIMARY KEY REFERENCES knowledge_entries(id) ON DELETE CASCADE,
    total_score INTEGER NOT NULL DEFAULT 0, dimensions TEXT NOT NULL DEFAULT '{}', scored_at TEXT NOT NULL DEFAULT (NOW()::text))`,
  `CREATE TABLE citations (id SERIAL PRIMARY KEY, entry_id INTEGER NOT NULL REFERENCES knowledge_entries(id) ON DELETE CASCADE,
    cited_by TEXT NOT NULL, context TEXT, created_at TEXT NOT NULL DEFAULT (NOW()::text), UNIQUE (entry_id, cited_by, context))`,
  `CREATE TABLE entry_outcomes (id SERIAL PRIMARY KEY, entry_id INTEGER NOT NULL REFERENCES knowledge_entries(id) ON DELETE CASCADE,
    outcome TEXT NOT NULL, agent_name TEXT, context TEXT, created_at TEXT NOT NULL DEFAULT (NOW()::text))`,
];

/** The same scenario on any engine: score, queue, reject (cooldown), approve, counters, outcome factor. */
async function scenario(db: DatabaseAdapter): Promise<Record<string, unknown>> {
  const old = new Date(Date.now() - 72 * 3600_000).toISOString();
  const ins = async (summary: string) => Number((await db.getAsync<{ id: number }>(
    `INSERT INTO knowledge_entries (content, summary, type, created_at) VALUES (?, ?, 'CONTEXT', ?) RETURNING id`, ['x'.repeat(300), summary, old]))!.id);
  const a = await ins('entry a'); const b = await ins('entry b');
  for (const id of [a, b]) for (const by of ['answer:1', 'answer:2']) {
    await db.runAsync('INSERT INTO citations (entry_id, cited_by, context) VALUES (?, ?, ?)', [id, by, 'doc#p1']);
  }
  const sa = await scoreEntry(db, a);
  await scoreEntry(db, a); // upsert, still one row
  const promo = new ScopePromotionService(db, logger);
  await ensurePromotionQueueTable(db);
  const queued = await promo.queueCandidates(await promo.scanForPromotionCandidates());
  await promo.reject(a, 'admin', 'later', 3);
  const rescan = (await promo.scanForPromotionCandidates()).map((c) => c.entryId);
  await promo.approve(b, 'admin', 'ok');
  await db.runAsync("INSERT INTO entry_outcomes (entry_id, outcome) VALUES (?, 'fail'), (?, 'fail')", [a, a]);
  const strat = new OutcomeStrategy(db); await strat.prime([a, b]);
  const row = (id: number) => ({ breakdown: { outcome_factor: 0 } as { outcome_factor: number }, id });
  const ra = row(a); strat.apply({ id: a } as never, ra.breakdown as never, {} as never);
  const rb = row(b); strat.apply({ id: b } as never, rb.breakdown as never, {} as never);
  return {
    score: sa!.totalScore, rows: (await db.allAsync('SELECT 1 FROM quality_scores')).length, queued: queued.queued,
    rescanHasA: rescan.includes(a), scopeB: (await db.getAsync<{ scope: string }>('SELECT scope FROM knowledge_entries WHERE id = ?', [b]))!.scope,
    cooldownSet: Boolean((await db.getAsync<{ c: string }>("SELECT cooldown_until AS c FROM kb_promotion_queue WHERE status = 'REJECTED'"))?.c),
    stats: await getSelfLearningStats(db), factorA: ra.breakdown.outcome_factor, factorB: rb.breakdown.outcome_factor,
  };
}

describe('self-learning parity', () => {
  beforeAll(() => setKbRagForTest({ selfLearningEnabled: 'true' }));
  afterAll(() => setKbRagForTest(null));

  it('SQLite scenario produces the reference result', async () => {
    const db = await makeLearningDb();
    const r = await scenario(db);
    expect(r).toMatchObject({ rows: 1, queued: 2, rescanHasA: false, scopeB: 'PROJECT', cooldownSet: true });
    expect(r.factorA as number).toBeLessThan(r.factorB as number);
    expect((r.stats as { promoteRate: number }).promoteRate).toBe(0.5);
  });

  describe('PostgreSQL (isolated schema)', () => {
    let h: IsolatedPgHarness | { skipReason: string };
    beforeAll(async () => {
      h = await setupIsolatedPg();
      if ('skipReason' in h) { console.warn(`[SA4E-474 PG parity] SKIPPED: ${h.skipReason}`); return; }
      for (const ddl of PG_DDL) await h.adapter.execAsync(ddl);
    });
    afterAll(async () => { if (h && !('skipReason' in h)) await h.cleanup(); });

    it('gives the same result as SQLite (AC-H.8)', async (ctx) => {
      if ('skipReason' in h) return ctx.skip();
      const pg = await scenario(h.adapter);
      const sqlite = await scenario(await makeLearningDb());
      expect(pg).toEqual(sqlite);
    });
  });
});
