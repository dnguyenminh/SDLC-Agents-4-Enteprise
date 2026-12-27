/**
 * SA4E-479 FEAT-002 — PostgreSQL parity of the executors on `sa4e_db_uat`, inside a throw-away
 * schema (dropped in afterAll). Order: 009 -> 010+020 -> 022 -> 011 -> vector migrate -> drain
 * plan -> vector rollback. Each apply converges and a second apply reports 0 changes.
 * Skips with an explicit reason when PostgreSQL is unreachable; REFUSES to run on `sa4e_db`.
 */
import { afterAll, describe, expect, it } from 'vitest';
import { createPgFixture, type PgFixture } from '../../../../vector/__tests__/pg-fixture.js';
import { seedLegacyPopulation } from '../../../../vector/__tests__/pg-fixture-schema.js';
import type { MigrationId } from '../../models/MigrationDescriptor.js';
import { getDescriptor } from '../../registry/MigrationRegistry.js';
import { createExecutor } from '../MigrationExecutor.js';
import { memSink, PG_BASE, pgCtx } from './exec-fixtures.js';

/** Open the fixture or return the skip reason. */
async function open(): Promise<{ fx: PgFixture | null; reason: string | null }> {
  try {
    const fx = await createPgFixture();
    if (!fx) return { fx: null, reason: 'no PostgreSQL target configured' };
    if (fx.database === 'sa4e_db') {
      await fx.cleanup();
      throw new Error('REFUSED: the executor parity suite never runs against the production database sa4e_db');
    }
    for (const sql of PG_BASE) await fx.client.query(sql);
    return { fx, reason: null };
  } catch (err) {
    if ((err as Error).message.startsWith('REFUSED')) throw err;
    return { fx: null, reason: `PostgreSQL unreachable: ${(err as Error).message}` };
  }
}

const { fx, reason } = await open();
const ctx = () => pgCtx(fx!.adapter, fx!.client, fx!.database);

/** plan -> apply -> verify -> re-plan 0 -> re-apply 0. */
async function convergeTwice(id: MigrationId): Promise<number> {
  const exec = createExecutor(getDescriptor(id));
  const plan = await exec.plan(ctx());
  expect(plan.changes).toBeGreaterThan(0);
  await exec.apply(ctx(), memSink());
  expect((await exec.verify(ctx())).ok).toBe(true);
  expect((await exec.plan(ctx())).changes).toBe(0);
  expect((await exec.apply(ctx(), memSink())).changes).toBe(0);
  return plan.changes;
}

describe.skipIf(!fx)(`executor PG parity (${reason ?? 'sa4e_db_uat throw-away schema'})`, () => {
  afterAll(async () => { await fx?.cleanup(); });

  it('targets the UAT/test database only', () => {
    expect(['sa4e_db_uat', 'sa4e_db_test']).toContain(fx!.database);
  });
  it('009 converges', async () => { await convergeTwice('m009-backlog-schema'); });
  it('010 + 020 (chunk) on UAT public: applied, re-plan 0, re-apply 0 (read-only, no write)', async () => {
    // The chunk reader's ledger SQL is unqualified (CLI contract): a throw-away schema would read
    // public.kb_schema_ledger, so the chunk family is checked read-only against the applied UAT schema.
    await fx!.client.query('SET search_path TO public');
    try {
      const exec = createExecutor(getDescriptor('m010-chunk-schema'));
      expect(await exec.status(ctx())).toBe('applied');
      expect((await exec.plan(ctx())).changes).toBe(0);
      expect((await exec.apply(ctx(), memSink())).changes).toBe(0);
      expect((await exec.verify(ctx())).ok).toBe(true);
    } finally {
      await fx!.client.query(`SET search_path TO ${fx!.schema}, public`);
    }
  });
  it('022 converges and writes ledger row 22', async () => {
    await convergeTwice('m022-generation-tables');
    const row = await fx!.client.query('SELECT version FROM kb_schema_ledger WHERE version = 22');
    expect(row.rowCount).toBe(1);
  });
  it('011 converges', async () => { await convergeTwice('m011-graph-unique-index'); });
  it('vector migrate converges (legacy rows -> provenance rows + HNSW)', async () => {
    await seedLegacyPopulation(fx!.client, 3, 1);
    expect(await convergeTwice('v467-vector-migrate')).toBe(5);
  });
  it('vector drain plans 0 changes with no pending task', async () => {
    const exec = createExecutor(getDescriptor('v467-vector-drain'));
    expect((await exec.plan(ctx())).changes).toBe(0);
    expect(await exec.status(ctx())).toBe('applied');
  });
  it('vector rollback removes the ticket rows and the v2 columns', async () => {
    const exec = createExecutor(getDescriptor('v467-vector-migrate'));
    const plan = await exec.rollbackPlan!(ctx());
    expect(plan.statements[0]).toMatch(/^DELETE FROM knowledge_vectors/);
    const res = await exec.rollbackApply!(ctx(), memSink());
    expect(res.report.deletedRows).toBe(4);
    expect(await exec.status(ctx())).toBe('not-applied');
  });
});

describe.runIf(!fx)('executor PG parity skipped', () => {
  it(`skips with a reason: ${reason}`, () => { expect(reason).toBeTruthy(); });
});
