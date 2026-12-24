/**
 * SA4E-471 AC-E.8 — SQLite/PostgreSQL parity of the doc-graph: migration 011 (legacy table, twice),
 * backfill (idempotent), refresh on update, delete in both directions (0 orphans), multi-hop.
 * PostgreSQL runs on the UAT database in an ISOLATED schema per run (never `public`, never sa4e_db).
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import type { TestContext } from 'vitest';
import type { DatabaseAdapter } from '../../../../database/adapters/DatabaseAdapter.js';
import { MemoryEngine } from '../../engine/core.js';
import { makeHybridDb } from '../../engine/hybrid/__tests__/hybrid-test-fixtures.js';
import { setupHybridPg, GATE_SCHEMA_PREFIX, type HybridPgHarness } from '../../engine/hybrid/__tests__/hybrid-pg-isolated-schema.js';
import { applyKbGraphMigration011 } from '../../migrations/011-kb-graph-unique-index.js';
import { runDocGraphBackfill } from '../DocGraphBackfill.js';
import { EdgeLifecycle } from '../EdgeLifecycle.js';
import { expandDocGraph } from '../MultiHopExpander.js';
import { DG_PROJECT, edgeKeys, loadGroundTruth, orphanCount, seedDocs } from './doc-graph-fixtures.js';
const gt = loadGroundTruth();
/** The scenario run on one engine; returns the observations compared across engines. */
async function scenario(db: DatabaseAdapter) {
  await seedDocs(db, gt.corpus);
  const first = await runDocGraphBackfill(db, { mode: 'apply' });
  const second = await runDocGraphBackfill(db, { mode: 'apply' });
  const afterBackfill = await edgeKeys(db);
  const hops = (await expandDocGraph(db, [gt.decisionId], DG_PROJECT, { depth: 2 })).neighbors.map((n) => n.entryId).sort();
  await new EdgeLifecycle(db).refreshEntry({ entryId: 2, content: 'Now only uses PostgresAdapter.', projectId: DG_PROJECT });
  const afterUpdate = await edgeKeys(db);
  await new MemoryEngine(db).deleteEntry(1);
  return { first: first.edgesInserted, second: second.edgesInserted, afterBackfill, hops, afterUpdate, afterDelete: await edgeKeys(db), orphans: await orphanCount(db) };
}
describe('SA4E-471 doc-graph — SQLite / PostgreSQL parity (UAT isolated schema)', () => {
  let pg: HybridPgHarness | null = null;
  let skipReason = '';
  let sqliteObs: Awaited<ReturnType<typeof scenario>>;
  beforeAll(async () => {
    const sqlite = await makeHybridDb();
    sqliteObs = await scenario(sqlite);
    await sqlite.disconnect();
    const h = await setupHybridPg();
    if ('skipReason' in h) { skipReason = h.skipReason; return; }
    pg = h;
  }, 120_000);
  afterAll(async () => { await pg?.cleanup(); }, 60_000);
  it('PG-00: isolated schema, never public / sa4e_db', (ctx: TestContext) => {
    if (!pg) ctx.skip(skipReason);
    expect(pg!.schema.startsWith(GATE_SCHEMA_PREFIX)).toBe(true);
    expect(pg!.database).not.toBe('sa4e_db');
  });
  it('PG-01: migration 011 on the legacy table, twice (columns, unique constraint, idempotent)', async (ctx: TestContext) => {
    if (!pg) ctx.skip(skipReason);
    await pg!.adapter.execAsync('ALTER TABLE knowledge_graph_edges DROP COLUMN IF EXISTS source_chunk_id');
    await pg!.adapter.execAsync('ALTER TABLE knowledge_graph_edges DROP COLUMN IF EXISTS target_chunk_id');
    const first = await applyKbGraphMigration011(pg!.adapter);
    expect(first.columnsAdded).toEqual(['source_chunk_id', 'target_chunk_id']);
    expect(await applyKbGraphMigration011(pg!.adapter)).toEqual({ columnsAdded: [], duplicatesRemoved: 0, uniqueIndexReady: true });
  });
  it('PG-02: insert / update / delete / multi-hop give the same graph as SQLite', async (ctx: TestContext) => {
    if (!pg) ctx.skip(skipReason);
    const pgObs = await scenario(pg!.adapter);
    expect(pgObs).toEqual(sqliteObs);
    expect(pgObs.first).toBeGreaterThan(0);
    expect(pgObs.second).toBe(0);
    expect(pgObs.hops).toEqual([...gt.depth1, ...gt.depth2].sort());
    expect(pgObs.afterDelete.some((k) => k.startsWith('1>') || k.includes('>1:'))).toBe(false);
    expect(pgObs.orphans).toBe(0);
  }, 120_000);
});
