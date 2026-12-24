/**
 * SA4E-459 Wave A (A5) — default-on gate of the hybrid flag, SQLite engine.
 * Flag ON (through the kbRag store, no process.env): (a) two users, same project;
 * (b) held-entry exclusion on every leg; (d) embedding failure => lexical-only + warning.
 * The PG twin lives in HybridDefaultGate.pg.test.ts (UAT isolated schema).
 */
import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';

const warn = vi.hoisted(() => vi.fn());
vi.mock('pino', () => {
  const fake: Record<string, unknown> = { warn, info: vi.fn(), debug: vi.fn(), error: vi.fn(), trace: vi.fn(), fatal: vi.fn() };
  fake.child = () => fake;
  return { default: () => fake, pino: () => fake };
});

import type { SqliteAdapter } from '../../../../../database/adapters/SqliteAdapter.js';
import { setKbRagForTest } from '../../../../../config/kb-rag/kb-rag-store.js';
import { isHybridSearchEnabled } from '../hybrid-config.js';
import { makeHybridDb } from './hybrid-test-fixtures.js';
import {
  GATE_PROJECT, GATE_QUERY, SQLITE_DIALECT, assertGateIsolation, fusedIds, gateService,
  legUnion, seedGateCorpus, type GateIds,
} from './hybrid-gate-scenarios.js';

describe('SA4E-459 A5 gate — hybrid flag ON (SQLite)', () => {
  let db: SqliteAdapter;
  let ids: GateIds;
  beforeAll(async () => {
    setKbRagForTest({ hybridSearchEnabled: 'true' });
    db = await makeHybridDb();
    ids = await seedGateCorpus(db, SQLITE_DIALECT);
  });
  afterAll(async () => { setKbRagForTest(null); await db.disconnect(); });

  it('GATE-00: the flag reads ON through the config layer', () => {
    expect(isHybridSearchEnabled()).toBe(true);
  });

  it('GATE-A1: two users, same project — neither sees the other personal (WORKSPACE) entry', async () => {
    await assertGateIsolation(db, ids);
  });

  it('GATE-B1: the vector and graph legs surface the held entry, fusion drops it for everyone', async () => {
    const legs = await legUnion(db);
    expect(legs.vector).toContain(ids.held);
    expect(legs.graph).toContain(ids.held);
    expect(legs.vector).toContain(ids.bUser); // the user filter is fusion's job as well
    for (const user of ['user-a', 'user-b']) expect(await fusedIds(db, user)).not.toContain(ids.held);
  });

  it('GATE-B2: a resolved hold makes the entry searchable again', async () => {
    await db.runAsync(`UPDATE knowledge_quarantine SET resolution = 'promoted', reviewed_by = 'rev', reviewed_at = ? WHERE entry_id = ?`, [new Date().toISOString(), ids.held]);
    expect(await fusedIds(db, 'user-a')).toContain(ids.held);
    await db.runAsync(`UPDATE knowledge_quarantine SET resolution = NULL, reviewed_by = NULL, reviewed_at = NULL WHERE entry_id = ?`, [ids.held]);
  });

  it('GATE-D1: embedding failure => lexical-only result, degraded flag and a warning log', async () => {
    warn.mockClear();
    const failing = { generateEmbeddingDetailed: async () => { throw new Error('onnx runtime crashed'); } };
    const res = await gateService(db, failing).search({ query: GATE_QUERY, scopeCtx: { userId: 'user-a', projectId: GATE_PROJECT }, limit: 50 });
    expect(res.degraded).toBe(true);
    expect(res.degrade_reason).toContain('onnx runtime crashed');
    expect(res.results.map((r) => r.entry.id).sort()).toEqual([ids.aUser, ids.shared].sort());
    const logged = warn.mock.calls.some((c) => JSON.stringify(c).includes('HYBRID_SEARCH_VECTOR_DEGRADE'));
    expect(logged).toBe(true);
  });
});
