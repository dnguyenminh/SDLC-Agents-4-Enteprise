/**
 * SA4E-470 — SQLite / PostgreSQL parity of the corrective pipeline over the hybrid KB search
 * (UAT database, ISOLATED schema per run — never public / sa4e_db): same verdicts, items and sources tried,
 * and the code-index fallback degrades the same way on both engines when the symbol tables are absent.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import type { TestContext } from 'vitest';
import type { DatabaseAdapter } from '../../../../database/adapters/DatabaseAdapter.js';
import { setKbRagForTest } from '../../../../config/kb-rag/kb-rag-store.js';
import { makeHybridDb } from '../../engine/hybrid/__tests__/hybrid-test-fixtures.js';
import { setupHybridPg, GATE_SCHEMA_PREFIX, type HybridPgHarness } from '../../engine/hybrid/__tests__/hybrid-pg-isolated-schema.js';
import { GATE_PROJECT, GATE_QUERY, PG_DIALECT, SQLITE_DIALECT, gateService, seedGateCorpus } from '../../engine/hybrid/__tests__/hybrid-gate-scenarios.js';
import { CorrectiveRetrievalService } from '../CorrectiveRetrievalService.js';
import { defaultFallbackChain } from '../FallbackChain.js';
import { QueryRewriter } from '../QueryRewriter.js';
import { toItem } from '../crag-search.js';
/** Run the in-scope and the out-of-scope question; keep the engine-neutral observations. */
async function observe(db: DatabaseAdapter) {
  const hybrid = gateService(db);
  const svc = new CorrectiveRetrievalService({
    retrieve: async (q) => (await hybrid.search({ query: q, scopeCtx: { userId: 'user-a', projectId: GATE_PROJECT }, limit: 10 })).results.map(toItem),
    rewriter: new QueryRewriter(null), fallbacks: defaultFallbackChain(db, GATE_PROJECT, 10),
  }, { threshold: 0.35, maxRounds: 2, tokenBudget: 1200 });
  const pick = (o: Awaited<ReturnType<typeof svc.run>>) => ({ status: o.status, ids: o.items.map((i) => i.id).sort(), tried: o.sourcesTried, label: o.label ?? null });
  return { inScope: pick(await svc.run(GATE_QUERY)), outOfScope: pick(await svc.run('pancake recipe')) };
}
describe('SA4E-470 CRAG — SQLite / PostgreSQL parity (UAT isolated schema)', () => {
  let pg: HybridPgHarness | null = null;
  let skipReason = '';
  let sqliteObs: Awaited<ReturnType<typeof observe>>;
  beforeAll(async () => {
    setKbRagForTest({});
    const sqlite = await makeHybridDb();
    await seedGateCorpus(sqlite, SQLITE_DIALECT);
    sqliteObs = await observe(sqlite);
    await sqlite.disconnect();
    const h = await setupHybridPg();
    if ('skipReason' in h) { skipReason = h.skipReason; return; }
    pg = h;
    await seedGateCorpus(h.adapter, PG_DIALECT);
  }, 120_000);
  afterAll(async () => { setKbRagForTest(null); await pg?.cleanup(); }, 60_000);
  it('PG-00: isolated schema, never public / sa4e_db', (ctx: TestContext) => {
    if (!pg) ctx.skip(skipReason);
    expect(pg!.schema.startsWith(GATE_SCHEMA_PREFIX)).toBe(true);
    expect(pg!.database).not.toBe('sa4e_db');
  });
  it('PG-01: same verdicts, items and sources tried as SQLite', async (ctx: TestContext) => {
    if (!pg) ctx.skip(skipReason);
    const pgObs = await observe(pg!.adapter);
    expect(pgObs).toEqual(sqliteObs);
    expect(pgObs.inScope).toMatchObject({ status: 'ok', ids: ['1', '3'] });
    expect(pgObs.outOfScope).toMatchObject({ status: 'insufficient', label: 'không đủ dữ liệu', tried: ['kb_semantic', 'search_symbols', 'kb_graph_query'] });
  }, 120_000);
});
