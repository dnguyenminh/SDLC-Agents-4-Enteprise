/**
 * SA4E-471 AC-E.4 / E.5 / E.7 — multi-hop expansion: depth 1 and 2 (default 2, ceiling 3), the ground truth
 * "which documents relate to decision ADR-12", the node cap with a warning, project isolation, and the
 * hybrid integration behind kbRag.docGraphEnabled.
 */
import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
const warn = vi.hoisted(() => vi.fn());
vi.mock('pino', () => {
  const fake: Record<string, unknown> = { warn, info: vi.fn(), debug: vi.fn(), error: vi.fn(), trace: vi.fn(), fatal: vi.fn() };
  fake.child = () => fake;
  return { default: () => fake, pino: () => fake };
});
import type { SqliteAdapter } from '../../../../database/adapters/SqliteAdapter.js';
import { setKbRagForTest } from '../../../../config/kb-rag/kb-rag-store.js';
import { MemoryEngine } from '../../engine/core.js';
import { HybridSearchService } from '../../engine/hybrid/HybridSearchService.js';
import { makeHybridDb } from '../../engine/hybrid/__tests__/hybrid-test-fixtures.js';
import { runDocGraphBackfill } from '../DocGraphBackfill.js';
import { DOC_GRAPH_DEPTH_CEILING, expandDocGraph } from '../MultiHopExpander.js';
import { DG_PROJECT, loadGroundTruth, seedDocs } from './doc-graph-fixtures.js';
const gt = loadGroundTruth();
const ids = (r: { neighbors: readonly { entryId: number }[] }) => r.neighbors.map((n) => n.entryId).sort();
describe('SA4E-471 multi-hop expansion (SQLite)', () => {
  let db: SqliteAdapter;
  beforeAll(async () => { db = await makeHybridDb(); await seedDocs(db, gt.corpus); await runDocGraphBackfill(db, { mode: 'apply' }); });
  afterAll(async () => { setKbRagForTest(null); await db.disconnect(); });
  it('E.4 depth 1 returns the direct neighbours of the decision', async () => {
    const r = await expandDocGraph(db, [gt.decisionId], DG_PROJECT, { depth: 1 });
    expect(ids(r)).toEqual(gt.depth1);
    expect(r.depthReached).toBe(1);
  });
  it('E.4/E.5 default depth (2) answers "which documents relate to decision ADR-12" (ground truth)', async () => {
    setKbRagForTest({});
    const r = await expandDocGraph(db, [gt.decisionId], DG_PROJECT);
    expect(ids(r)).toEqual([...gt.depth1, ...gt.depth2].sort());
    expect(r.neighbors.filter((n) => n.hop === 2).map((n) => n.entryId).sort()).toEqual(gt.depth2);
    for (const u of gt.unrelated) expect(ids(r)).not.toContain(u);
  });
  it('E.4 depth is clamped to the ceiling 3 and the configured value is honoured', async () => {
    setKbRagForTest({ docGraphMaxDepth: '1' });
    expect(ids(await expandDocGraph(db, [gt.decisionId], DG_PROJECT))).toEqual(gt.depth1);
    const deep = await expandDocGraph(db, [gt.decisionId], DG_PROJECT, { depth: 9 });
    expect(deep.depthReached).toBeLessThanOrEqual(DOC_GRAPH_DEPTH_CEILING);
    setKbRagForTest({});
  });
  it('E.7 node cap cuts the expansion and logs a warning', async () => {
    warn.mockClear();
    const r = await expandDocGraph(db, [gt.decisionId], DG_PROJECT, { nodeCap: 2 });
    expect(r.neighbors).toHaveLength(2);
    expect(r.truncated).toBe(true);
    expect(warn).toHaveBeenCalledWith(expect.objectContaining({ cap: 2 }), expect.stringContaining('node cap'));
  });
  it('isolation: the entry of another project is never reached', async () => {
    const r = await expandDocGraph(db, [gt.decisionId], DG_PROJECT, { depth: 3 });
    expect(ids(r)).not.toContain(9);
  });
  it('hybrid integration: docGraphEnabled brings the 2-hop documents into mem_search results', async () => {
    const service = new HybridSearchService({ db, engine: new MemoryEngine(db), embedder: { generateEmbeddingDetailed: async () => { throw new Error('no model'); } } });
    const ask = async () => (await service.search({ query: 'ADR-12', scopeCtx: { userId: 'tester', projectId: DG_PROJECT }, limit: 20 })).results.map((r) => r.entry.id);
    setKbRagForTest({ docGraphEnabled: 'false' });
    const off = await ask();
    setKbRagForTest({ docGraphEnabled: 'true' });
    const on = await ask();
    expect(off).not.toContain(5);
    expect(on).toEqual(expect.arrayContaining([1, 5, 6]));
    expect(on).not.toContain(9);
  });
});
