/**
 * SA4E-459 Wave A (A5) — default-on gate of the hybrid flag on PostgreSQL:
 * the UAT database, an ISOLATED schema per run (see hybrid-pg-isolated-schema.ts).
 * Same scenarios as the SQLite suite: two users / one project, held-entry exclusion,
 * embedding failure => lexical-only.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import type { TestContext } from 'vitest';
import { setKbRagForTest } from '../../../../../config/kb-rag/kb-rag-store.js';
import { setupHybridPg, GATE_SCHEMA_PREFIX, type HybridPgHarness } from './hybrid-pg-isolated-schema.js';
import {
  GATE_PROJECT, GATE_QUERY, PG_DIALECT, assertGateIsolation, fusedIds, gateService,
  legUnion, seedGateCorpus, type GateIds,
} from './hybrid-gate-scenarios.js';

describe('SA4E-459 A5 gate — hybrid flag ON (PostgreSQL, UAT isolated schema)', () => {
  let harness: HybridPgHarness | null = null;
  let skipReason = '';
  let ids: GateIds;
  beforeAll(async () => {
    setKbRagForTest({ hybridSearchEnabled: 'true' });
    const h = await setupHybridPg();
    if ('skipReason' in h) { skipReason = h.skipReason; return; }
    harness = h;
    ids = await seedGateCorpus(h.adapter, PG_DIALECT);
  }, 120_000);
  afterAll(async () => { setKbRagForTest(null); await harness?.cleanup(); }, 60_000);

  it('PG-00: runs in an isolated schema, never public', (ctx: TestContext) => {
    if (!harness) ctx.skip(skipReason);
    expect(harness!.schema.startsWith(GATE_SCHEMA_PREFIX)).toBe(true);
    expect(harness!.database).not.toBe('sa4e_db');
  });

  it('PG-A1: two users, same project — neither sees the other personal entry', async (ctx: TestContext) => {
    if (!harness) ctx.skip(skipReason);
    await assertGateIsolation(harness!.adapter, ids);
    // The PG BM25 leg (tsvector) really ran: no leg error on the fused search.
    const res = await gateService(harness!.adapter).search({ query: GATE_QUERY, scopeCtx: { userId: 'user-a', projectId: GATE_PROJECT }, limit: 50 });
    expect(res.leg_errors).toEqual([]);
    expect(res.degraded).toBe(false);
  });

  it('PG-B1: held entry reaches the vector/graph legs and is dropped by fusion', async (ctx: TestContext) => {
    if (!harness) ctx.skip(skipReason);
    const legs = await legUnion(harness!.adapter);
    expect(legs.vector).toContain(ids.held);
    expect(legs.graph).toContain(ids.held);
    for (const user of ['user-a', 'user-b']) expect(await fusedIds(harness!.adapter, user)).not.toContain(ids.held);
  });

  it('PG-D1: embedding failure => lexical-only result with the degraded flag', async (ctx: TestContext) => {
    if (!harness) ctx.skip(skipReason);
    const failing = { generateEmbeddingDetailed: async () => { throw new Error('onnx runtime crashed'); } };
    const res = await gateService(harness!.adapter, failing).search({ query: GATE_QUERY, scopeCtx: { userId: 'user-a', projectId: GATE_PROJECT }, limit: 50 });
    expect(res.degraded).toBe(true);
    expect(res.leg_errors).toEqual([]); // BM25 (tsvector) + graph answer: lexical-only
    expect(res.results.map((r) => r.entry.id).sort()).toEqual([ids.aUser, ids.shared].sort());
  });
});
