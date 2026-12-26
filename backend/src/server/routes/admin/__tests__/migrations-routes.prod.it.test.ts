/**
 * SA4E-479 FEAT-003 — production-class refusals (TDD 4 checks 10-12, BR-02). The prod target is
 * FAKE (a PostgreSQL name the real server does not have here): the real `sa4e_db` is never
 * touched (BR-07). Fake executor + opener stand in for the PG-only machinery; the guard chain,
 * plan store, audit and lock are the real ones.
 */
import { createHash, randomUUID } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { TargetInfo } from '../../../../modules/memory/migrations/console/models/MigrationStatus.js';
import type { Harness } from './migrations-test-harness.js';
import { buildHarness, fakeExecutor, fakeOpener, json, req } from './migrations-test-harness.js';

const BASE = '/api/admin/migrations';
const M009 = `${BASE}/m009-backlog-schema`;
const PROD: TargetInfo = { database: 'sa4e_db', engine: 'postgresql', pgvector: '0.8.0', isProduction: true };

/** A prod-classified harness with the fake executor machinery. */
function prodHarness(optIn: boolean): Promise<Harness> {
  return buildHarness({
    target: PROD, optIn: () => optIn, createExecutor: () => fakeExecutor(), openContext: fakeOpener(),
  });
}

/** Plan m009 on the given app. */
async function prodPlan(app: Harness['app']): Promise<Record<string, any>> {
  return json(await req(app, 'POST', `${M009}/plan`, {}));
}

/** Insert a real, checksum-correct backup file + record for the prod target; returns its id. */
async function seedBackup(h: Harness): Promise<string> {
  const content = Buffer.concat([Buffer.from('PGDMP'), Buffer.alloc(64, 7)]);
  const fileName = 'sa4e_db_2026-01-01-00-00-00.dump';
  writeFileSync(path.join(h.backupDir, fileName), content);
  const backupId = randomUUID();
  await h.services.backupRepo.insert({
    backupId, databaseName: PROD.database, fileName,
    sha256: createHash('sha256').update(content).digest('hex'), sizeBytes: content.length,
    takenAt: new Date().toISOString(), recordedBy: 'u-admin', mode: 'recorded',
  });
  return backupId;
}

let h: Harness | null = null;
afterEach(async () => { await h?.cleanup(); h = null; });

describe('production refusals (checks 10-12)', () => {
  it('opt-in OFF refuses the apply 403 PROD_UI_DISABLED with a refusal audit', async () => {
    h = await prodHarness(false);
    const plan = await prodPlan(h.app);
    const res = await req(h.app, 'POST', `${M009}/apply`, { planId: plan.planId, planHash: plan.planHash });
    expect(res.status).toBe(403);
    expect((await json(res)).error).toBe('PROD_UI_DISABLED');
    expect(h.audits.some((a) => a.action === 'MIGRATION_APPLY_REFUSED')).toBe(true);
  });

  it('opt-in ON without a backup record refuses 412 BACKUP_REQUIRED', async () => {
    h = await prodHarness(true);
    const plan = await prodPlan(h.app);
    const res = await req(h.app, 'POST', `${M009}/apply`, { planId: plan.planId, planHash: plan.planHash });
    expect(res.status).toBe(412);
    expect((await json(res)).error).toBe('BACKUP_REQUIRED');
  });

  it('a wrong typed name is 412 CONFIRMATION_MISMATCH; the right one starts the job', async () => {
    h = await prodHarness(true);
    const backupId = await seedBackup(h);
    const plan = await prodPlan(h.app);
    const wrong = await req(h.app, 'POST', `${M009}/apply`, { planId: plan.planId, planHash: plan.planHash, backupId, confirmDatabase: 'other_db' });
    expect(wrong.status).toBe(412);
    expect((await json(wrong)).error).toBe('CONFIRMATION_MISMATCH');
    const right = await req(h.app, 'POST', `${M009}/apply`, { planId: plan.planId, planHash: plan.planHash, backupId, confirmDatabase: PROD.database });
    expect(right.status).toBe(202);
    await h.services.runner.idle();
  });

  it('a prod apply without confirmDatabase at all is refused (field is required in prod)', async () => {
    h = await prodHarness(true);
    const backupId = await seedBackup(h);
    const plan = await prodPlan(h.app);
    const res = await req(h.app, 'POST', `${M009}/apply`, { planId: plan.planId, planHash: plan.planHash, backupId });
    expect(res.status).toBe(412);
    expect((await json(res)).error).toBe('CONFIRMATION_MISMATCH');
  });
});