/**
 * SA4E-479 FEAT-002 — ControlledVersionExecutor on SQLite: for 009, 011 and 022 the plan lists the
 * pending steps, apply converges, verify passes, and a second plan/apply reports 0 changes.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { SqliteAdapter } from '../../../../../../database/adapters/SqliteAdapter.js';
import type { DatabaseAdapter } from '../../../../../../database/adapters/DatabaseAdapter.js';
import { getDescriptor } from '../../registry/MigrationRegistry.js';
import { createExecutor } from '../MigrationExecutor.js';
import { EDGE_SEED, memSink, SQLITE_BASE, sqliteCtx } from './exec-fixtures.js';

const IDS = ['m009-backlog-schema', 'm011-graph-unique-index', 'm022-generation-tables'] as const;

describe('ControlledVersionExecutor (SQLite)', () => {
  let db: SqliteAdapter;
  beforeEach(async () => {
    db = new SqliteAdapter(':memory:');
    await db.connect();
    for (const sql of SQLITE_BASE) await db.execAsync(sql);
    for (const [s, t, r] of EDGE_SEED) {
      await db.runAsync('INSERT INTO knowledge_graph_edges (source_id, target_id, relation) VALUES (?, ?, ?)', [s, t, r]);
    }
  });
  afterEach(async () => { await db.disconnect(); });

  for (const id of IDS) {
    it(`${id}: plan -> apply -> verify -> second apply = 0 changes`, async () => {
      const exec = createExecutor(getDescriptor(id));
      const ctx = sqliteCtx(db as unknown as DatabaseAdapter);
      expect(await exec.status(ctx)).toBe('not-applied');
      const plan = await exec.plan(ctx);
      expect(plan.changes).toBeGreaterThan(0);
      expect(plan.effectsChecksum).toMatch(/^[a-f0-9]{64}$/);
      const first = await exec.apply(ctx, memSink());
      expect(first.changes).toBe(plan.changes);
      expect((await exec.verify(ctx)).ok).toBe(true);
      expect((await exec.plan(ctx)).changes).toBe(0);
      expect((await exec.apply(ctx, memSink())).changes).toBe(0);
      expect(await exec.status(ctx)).toBe('applied');
    });
  }

  it('011 plan counts the duplicate edge it will delete', async () => {
    const plan = await createExecutor(getDescriptor('m011-graph-unique-index')).plan(sqliteCtx(db as unknown as DatabaseAdapter));
    expect(plan.statements).toContain('DELETE 1 duplicate row(s)');
    expect(plan.warnings.join(' ')).toContain('1 duplicate edge');
  });

  it('the fingerprint changes when the live state changes', async () => {
    const exec = createExecutor(getDescriptor('m009-backlog-schema'));
    const ctx = sqliteCtx(db as unknown as DatabaseAdapter);
    const before = await exec.stateFingerprint(ctx);
    expect(await exec.stateFingerprint(ctx)).toBe(before);
    await exec.apply(ctx, memSink());
    expect(await exec.stateFingerprint(ctx)).not.toBe(before);
  });

  it('022 ledger row is part of the plan ledger snapshot after apply', async () => {
    const exec = createExecutor(getDescriptor('m022-generation-tables'));
    const ctx = sqliteCtx(db as unknown as DatabaseAdapter);
    expect((await exec.plan(ctx)).ledgerSnapshot).toEqual([]);
    await exec.apply(ctx, memSink());
    const snap = (await exec.plan(ctx)).ledgerSnapshot;
    expect(snap.map((r) => r.version)).toEqual([22]);
  });

  it('PostgreSQL-only executors refuse on SQLite with ENGINE_NOT_SUPPORTED', async () => {
    const ctx = sqliteCtx(db as unknown as DatabaseAdapter);
    await expect(createExecutor(getDescriptor('m010-chunk-schema')).plan(ctx)).rejects.toMatchObject({ code: 'ENGINE_NOT_SUPPORTED' });
    await expect(createExecutor(getDescriptor('v467-vector-migrate')).status(ctx)).rejects.toMatchObject({ code: 'ENGINE_NOT_SUPPORTED' });
  });
});
