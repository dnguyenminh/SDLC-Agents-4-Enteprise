/**
 * SA4E-479 FEAT-003 — plan/apply/verify route behaviour on SQLite with the REAL executors
 * (happy path, idempotent re-plan) plus the guard refusals that do not need a production target
 * (tampered hash, expired plan, JOB_RUNNING, ENGINE_NOT_SUPPORTED, ROLLBACK_NOT_SUPPORTED).
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Harness } from './migrations-test-harness.js';
import { buildHarness, json, req } from './migrations-test-harness.js';

const BASE = '/api/admin/migrations';
const M009 = `${BASE}/m009-backlog-schema`;
const UUID = '123e4567-e89b-42d3-a456-426614174000';
let h: Harness;

beforeEach(async () => { h = await buildHarness(); });
afterEach(async () => { await h.cleanup(); });

/** Plan one migration and return the validated plan body. */
async function planOf(app: Harness['app'], id: string): Promise<Record<string, any>> {
  return json(await req(app, 'POST', `${BASE}/${id}/plan`, {}));
}

describe('plan -> apply -> verify happy path (real executors, SQLite)', () => {
  it('applies m009 as a job, verifies it and re-plans 0 changes (AC-03.7)', async () => {
    const plan = await planOf(h.app, 'm009-backlog-schema');
    expect(plan.planHash).toMatch(/^[a-f0-9]{64}$/);
    const applied = await req(h.app, 'POST', `${M009}/apply`, { planId: plan.planId, planHash: plan.planHash });
    expect(applied.status).toBe(202);
    await h.services.runner.idle();
    const job = await json(await req(h.app, 'GET', `${BASE}/jobs/${(await json(applied)).jobId}`));
    expect(job.state).toBe('succeeded');
    const verified = await json(await req(h.app, 'POST', `${M009}/verify`, {}));
    expect(verified).toMatchObject({ ok: true, status: 'applied' });
    expect((await planOf(h.app, 'm009-backlog-schema')).effects).toHaveLength(0);
  });

  it('audits MIGRATION_PLAN and MIGRATION_APPLY_START for the happy path', async () => {
    const plan = await planOf(h.app, 'm009-backlog-schema');
    await req(h.app, 'POST', `${M009}/apply`, { planId: plan.planId, planHash: plan.planHash });
    await h.services.runner.idle();
    const actions = h.audits.map((a) => a.action);
    expect(actions).toContain('MIGRATION_PLAN');
    expect(actions).toContain('MIGRATION_APPLY_START');
  });
});

describe('guard refusals (TDD 4)', () => {
  it('a tampered planHash is 409 PLAN_MISMATCH and writes a refusal audit', async () => {
    const plan = await planOf(h.app, 'm009-backlog-schema');
    const res = await req(h.app, 'POST', `${M009}/apply`, { planId: plan.planId, planHash: 'a'.repeat(64) });
    expect(res.status).toBe(409);
    expect((await json(res)).error).toBe('PLAN_MISMATCH');
    const refused = h.audits.find((a) => a.action === 'MIGRATION_APPLY_REFUSED');
    expect(refused?.changes).toContain('PLAN_MISMATCH');
  });

  it('an expired plan is 409 PLAN_EXPIRED', async () => {
    let t = 1_700_000_000_000;
    const frozen = await buildHarness({ now: () => t });
    try {
      const plan = await planOf(frozen.app, 'm009-backlog-schema');
      t += 16 * 60 * 1000; // beyond the 15-minute TTL (BR-06)
      const res = await req(frozen.app, 'POST', `${M009}/apply`, { planId: plan.planId, planHash: plan.planHash });
      expect(res.status).toBe(409);
      expect((await json(res)).error).toBe('PLAN_EXPIRED');
    } finally { await frozen.cleanup(); }
  });

  it('a held job lock refuses the apply with 409 JOB_RUNNING (BR-05)', async () => {
    const plan = await planOf(h.app, 'm009-backlog-schema');
    const handle = await h.services.lock.acquire('external-job', null);
    try {
      const res = await req(h.app, 'POST', `${M009}/apply`, { planId: plan.planId, planHash: plan.planHash });
      expect(res.status).toBe(409);
      expect((await json(res)).error).toBe('JOB_RUNNING');
    } finally { await handle.release(); }
  });

  it('a PostgreSQL-only id on SQLite is 409 ENGINE_NOT_SUPPORTED', async () => {
    const res = await req(h.app, 'POST', `${BASE}/m010-chunk-schema/plan`, {});
    expect(res.status).toBe(409);
    expect((await json(res)).error).toBe('ENGINE_NOT_SUPPORTED');
  });

  it('rollback of a forward-only id is 405 ROLLBACK_NOT_SUPPORTED (plan and apply)', async () => {
    const plan = await req(h.app, 'POST', `${M009}/rollback/plan`, {});
    expect(plan.status).toBe(405);
    expect((await json(plan)).error).toBe('ROLLBACK_NOT_SUPPORTED');
    const apply = await req(h.app, 'POST', `${M009}/rollback/apply`, { planId: UUID, planHash: 'a'.repeat(64) });
    expect(apply.status).toBe(405);
  });
});