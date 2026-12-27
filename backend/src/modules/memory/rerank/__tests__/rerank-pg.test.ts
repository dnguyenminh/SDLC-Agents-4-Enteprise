/**
 * SA4E-469 — SQLite / PostgreSQL parity of the rerank stage inside the hybrid search (the stage is DB-free;
 * the candidates come from either engine). UAT database, isolated schema per run (never public / sa4e_db).
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import type { TestContext } from 'vitest';
import type { DatabaseAdapter } from '../../../../database/adapters/DatabaseAdapter.js';
import { setKbRagForTest } from '../../../../config/kb-rag/kb-rag-store.js';
import { makeHybridDb } from '../../engine/hybrid/__tests__/hybrid-test-fixtures.js';
import { setupHybridPg, GATE_SCHEMA_PREFIX, type HybridPgHarness } from '../../engine/hybrid/__tests__/hybrid-pg-isolated-schema.js';
import { GATE_PROJECT, GATE_QUERY, PG_DIALECT, SQLITE_DIALECT, gateService, seedGateCorpus } from '../../engine/hybrid/__tests__/hybrid-gate-scenarios.js';
import { setRerankScorerForTest } from '../hybrid-rerank.js';
/** Fake scorer: prefers the entry whose text holds "shared" (deterministic, engine-neutral). */
const scorer = { score: async (_q: string, docs: readonly string[]) => docs.map((d) => (d.includes('shared') ? 5 : d.length / 1000)) };
async function observe(db: DatabaseAdapter) {
  const res = await gateService(db).search({ query: GATE_QUERY, scopeCtx: { userId: 'user-a', projectId: GATE_PROJECT }, limit: 10 });
  return { order: res.results.map((r) => r.entry.id), applied: res.rerank?.applied };
}
describe('SA4E-469 rerank — SQLite / PostgreSQL parity (UAT isolated schema)', () => {
  let pg: HybridPgHarness | null = null;
  let skipReason = '';
  let sqliteObs: Awaited<ReturnType<typeof observe>>;
  beforeAll(async () => {
    setKbRagForTest({ rerankerEnabled: 'true', rerankerCacheTtlSec: '0' });
    setRerankScorerForTest(scorer);
    const sqlite = await makeHybridDb();
    await seedGateCorpus(sqlite, SQLITE_DIALECT);
    sqliteObs = await observe(sqlite);
    await sqlite.disconnect();
    const h = await setupHybridPg();
    if ('skipReason' in h) { skipReason = h.skipReason; return; }
    pg = h;
    await seedGateCorpus(h.adapter, PG_DIALECT);
  }, 120_000);
  afterAll(async () => { setKbRagForTest(null); setRerankScorerForTest(undefined); await pg?.cleanup(); }, 60_000);
  it('PG-01: same reranked order on both engines, scope-filtered candidates only', async (ctx: TestContext) => {
    if (!pg) ctx.skip(skipReason);
    expect(pg!.schema.startsWith(GATE_SCHEMA_PREFIX)).toBe(true);
    const pgObs = await observe(pg!.adapter);
    expect(pgObs).toEqual(sqliteObs);
    expect(pgObs).toEqual({ order: [3, 1], applied: true });
  }, 120_000);
});
