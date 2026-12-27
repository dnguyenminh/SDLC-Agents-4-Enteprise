/**
 * SA4E-471 AC-E.1 / AC-E.2 — backfill: plan writes nothing, apply fills knowledge_graph_edges with a
 * per-strategy count, a second apply inserts 0 (no duplicates), entries are never linked across projects.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
const info = vi.hoisted(() => vi.fn());
vi.mock('pino', () => {
  const fake: Record<string, unknown> = { info, warn: vi.fn(), debug: vi.fn(), error: vi.fn(), trace: vi.fn(), fatal: vi.fn() };
  fake.child = () => fake;
  return { default: () => fake, pino: () => fake };
});
import type { SqliteAdapter } from '../../../../database/adapters/SqliteAdapter.js';
import { makeHybridDb } from '../../engine/hybrid/__tests__/hybrid-test-fixtures.js';
import { runDocGraphBackfill } from '../DocGraphBackfill.js';
import { edgeKeys, loadGroundTruth, seedDocs } from './doc-graph-fixtures.js';
describe('SA4E-471 doc-graph backfill (SQLite)', () => {
  let db: SqliteAdapter;
  beforeEach(async () => { db = await makeHybridDb(); await seedDocs(db, loadGroundTruth().corpus); info.mockClear(); });
  afterEach(async () => { await db.disconnect(); });
  it('E.1 plan reports the edges and writes nothing', async () => {
    const plan = await runDocGraphBackfill(db, { mode: 'plan' });
    expect(plan.edgesFound).toBeGreaterThan(0);
    expect(plan.edgesNew).toBe(plan.edgesFound);
    expect(plan.edgesInserted).toBe(0);
    expect(await edgeKeys(db)).toEqual([]);
  });
  it('E.1 apply makes knowledge_graph_edges non-empty and logs a count per strategy', async () => {
    const res = await runDocGraphBackfill(db, { mode: 'apply' });
    expect(res.edgesInserted).toBeGreaterThan(0);
    expect((await edgeKeys(db)).length).toBe(res.edgesInserted);
    expect(Object.keys(res.byStrategy).sort()).toEqual(['belongs-to', 'class-name-ref', 'file-path-ref', 'ticket-ref']);
    const logged = info.mock.calls.filter((c) => String(c[1]).includes('backfill edges by strategy')).map((c) => c[0].strategy);
    expect(logged.sort()).toEqual(['belongs-to', 'class-name-ref', 'file-path-ref', 'ticket-ref']);
  });
  it('E.2 a second apply inserts 0 and leaves no duplicates', async () => {
    await runDocGraphBackfill(db, { mode: 'apply' });
    const before = await edgeKeys(db);
    const again = await runDocGraphBackfill(db, { mode: 'apply' });
    expect(again.edgesInserted).toBe(0);
    expect(again.edgesNew).toBe(0);
    const after = await edgeKeys(db);
    expect(after).toEqual(before);
    expect(new Set(after).size).toBe(after.length);
  });
  it('isolation: the entry of another project is never linked', async () => {
    await runDocGraphBackfill(db, { mode: 'apply' });
    expect((await edgeKeys(db)).filter((k) => /(^9>|>9:)/.test(k))).toEqual([]);
  });
});
