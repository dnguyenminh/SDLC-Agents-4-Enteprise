/** SA4E-479 — MigrationGuardService: each code, the order, audit-first, CLI parity at check 13. */
import { describe, expect, it } from 'vitest';
import { ConsoleError } from '../../models/ConsoleError.js';
import type { GuardContext } from '../../models/GuardContext.js';
import type { PlanHashInput } from '../../models/PlanRecord.js';
import { MigrationAudit } from '../../audit/MigrationAudit.js';
import type { AuditSink } from '../../audit/MigrationAudit.js';
import { PlanService } from '../../plan/PlanService.js';
import { PlanStore } from '../../plan/PlanStore.js';
import { getDescriptor } from '../../registry/MigrationRegistry.js';
import { MigrationGuardService } from '../MigrationGuardService.js';
import type { GuardDeps } from '../MigrationGuardService.js';
import * as vector from '../../../../vector/cli-contract.js';

const UAT = { database: 'sa4e_db_uat', engine: 'postgresql', pgvector: '0.8.0', isProduction: false } as const;
const PROD = { database: 'sa4e_db', engine: 'postgresql', pgvector: '0.8.0', isProduction: true } as const;
const USER = { userId: 'u1', username: 'admin', ip: '1.1.1.1', impersonating: false };

interface Rig { svc: MigrationGuardService; rows: Array<{ action: string; body: any }>; plans: PlanService; deps: Partial<GuardDeps> }

function rig(over: Partial<GuardDeps> = {}, failAudit = false): Rig {
  const rows: Rig['rows'] = [];
  const sink: AuditSink = {
    write: async (_a, action, _id, changes) => { if (failAudit) throw new Error('down'); rows.push({ action, body: JSON.parse(changes) }); },
    lastEntryHash: async () => '0'.repeat(64),
  };
  const plans = new PlanService(new PlanStore());
  const deps: GuardDeps = {
    plans, audit: new MigrationAudit(sink), jobRunning: async () => false, isApplied: async () => true,
    optInAllowed: () => true, verifyBackup: async () => undefined, ...over,
  };
  return { svc: new MigrationGuardService(deps), rows, plans, deps };
}

function makeCtx(r: Rig, id: Parameters<typeof getDescriptor>[0], target: GuardContext['target'], over: Partial<GuardContext> = {}, kind: 'apply' | 'rollback' = 'apply'): GuardContext {
  const input: PlanHashInput = { migrationId: id, kind, database: target.database, engine: target.engine,
    effectsChecksum: 'e', ledgerSnapshot: [], stateFingerprint: 'fp' };
  const plan = r.plans.create('u1', input);
  return { descriptor: getDescriptor(id), kind, target, user: USER, jobId: 'job-1',
    request: { planId: plan.planId, planHash: plan.planHash, confirmDatabase: target.database, backupId: '123e4567-e89b-42d3-a456-426614174000' },
    liveFingerprint: async () => 'fp', ...over };
}

async function codeOf(p: Promise<unknown>): Promise<string> {
  try { await p; return 'OK'; } catch (e) { return (e as ConsoleError).code; }
}

describe('MigrationGuardService', () => {
  it('passes on UAT: returns the synthetic env, writes APPLY_START, consumes the plan', async () => {
    const r = rig();
    const ctx = makeCtx(r, 'm022-generation-tables', UAT);
    const pass = await r.svc.evaluate(ctx);
    expect(pass.env).toMatchObject({ KB_CHUNK_ALLOW_WRITE: '1', KB_CHUNK_TARGET_DB: 'sa4e_db_uat' });
    expect(r.rows.map((x) => x.action)).toEqual(['MIGRATION_APPLY_START']);
    expect(r.rows[0].body).toMatchObject({ jobId: 'job-1', planHash: ctx.request.planHash });
    expect(await codeOf(r.svc.evaluate(ctx))).toBe('PLAN_MISMATCH');
  });

  it('refuses impersonation, unsupported rollback, unsupported engine, missing prerequisite', async () => {
    const r = rig({ isApplied: async () => false });
    expect(await codeOf(r.svc.evaluate(makeCtx(r, 'm009-backlog-schema', UAT, { user: { ...USER, impersonating: true } })))).toBe('IMPERSONATION_NOT_ALLOWED');
    expect(await codeOf(r.svc.evaluate(makeCtx(r, 'm009-backlog-schema', UAT, {}, 'rollback')))).toBe('ROLLBACK_NOT_SUPPORTED');
    const sqlite = { ...UAT, database: 'sqlite', engine: 'sqlite', pgvector: null } as const;
    expect(await codeOf(r.svc.evaluate(makeCtx(r, 'm010-chunk-schema', sqlite)))).toBe('ENGINE_NOT_SUPPORTED');
    expect(await codeOf(r.svc.evaluate(makeCtx(r, 'v467-vector-drain', UAT)))).toBe('PREREQUISITE_NOT_MET');
  });

  it('refuses while a job runs (JOB_RUNNING) and for a missing plan', async () => {
    const r = rig({ jobRunning: async () => true });
    expect(await codeOf(r.svc.evaluate(makeCtx(r, 'm009-backlog-schema', UAT)))).toBe('JOB_RUNNING');
    const r2 = rig();
    const ctx = makeCtx(r2, 'm009-backlog-schema', UAT);
    expect(await codeOf(r2.svc.evaluate({ ...ctx, request: { ...ctx.request, planId: '123e4567-e89b-42d3-a456-426614174999' } }))).toBe('PLAN_MISMATCH');
  });

  it('refuses a changed database after the plan (PLAN_MISMATCH)', async () => {
    const r = rig();
    const ctx = makeCtx(r, 'm009-backlog-schema', UAT, { liveFingerprint: async () => 'other' });
    expect(await codeOf(r.svc.evaluate(ctx))).toBe('PLAN_MISMATCH');
  });

  it('production: setting off, no backup, wrong typed name, each refused in that order', async () => {
    const off = rig({ optInAllowed: () => false, verifyBackup: async () => { throw new ConsoleError('BACKUP_REQUIRED', 'x'); } });
    expect(await codeOf(off.svc.evaluate(makeCtx(off, 'm022-generation-tables', PROD)))).toBe('PROD_UI_DISABLED');
    const nb = rig({ verifyBackup: async () => { throw new ConsoleError('BACKUP_REQUIRED', 'x'); } });
    expect(await codeOf(nb.svc.evaluate(makeCtx(nb, 'm022-generation-tables', PROD)))).toBe('BACKUP_REQUIRED');
    const wn = rig();
    const ctx = makeCtx(wn, 'm022-generation-tables', PROD);
    expect(await codeOf(wn.svc.evaluate({ ...ctx, request: { ...ctx.request, confirmDatabase: 'SA4E_DB' } }))).toBe('CONFIRMATION_MISMATCH');
    expect(await codeOf(wn.svc.evaluate({ ...ctx, request: { ...ctx.request, confirmDatabase: undefined } }))).toBe('CONFIRMATION_MISMATCH');
  });

  it('production passes with opt-in, backup and the exact name; env carries ALLOW_PROD', async () => {
    const r = rig();
    const pass = await r.svc.evaluate(makeCtx(r, 'm022-generation-tables', PROD));
    expect(pass.env.KB_CHUNK_ALLOW_PROD).toBe('1');
  });

  it('non-production skips checks 10 to 12', async () => {
    const r = rig({ optInAllowed: () => false, verifyBackup: async () => { throw new ConsoleError('BACKUP_REQUIRED', 'x'); } });
    const ctx = makeCtx(r, 'm022-generation-tables', UAT);
    expect(await codeOf(r.svc.evaluate({ ...ctx, request: { ...ctx.request, confirmDatabase: undefined, backupId: undefined } }))).toBe('OK');
  });

  it('check 13 returns the CLI code: vector family on sa4e_db_test (CLI parity)', async () => {
    const test = { ...UAT, database: 'sa4e_db_test' } as const;
    const r = rig();
    const code = await codeOf(r.svc.evaluate(makeCtx(r, 'v467-vector-migrate', test)));
    const cli = vector.checkTargetDatabase({ KB_VECTOR_TARGET_DB: 'sa4e_db_test' }, 'sa4e_db_test');
    expect(code).toBe(cli.code);
    expect(code).toBe('KB_VECTOR_WRONG_DATABASE');
    const chunkOk = rig();
    expect(await codeOf(chunkOk.svc.evaluate(makeCtx(chunkOk, 'm022-generation-tables', test)))).toBe('OK');
  });

  it('writes MIGRATION_APPLY_REFUSED with the reason code only', async () => {
    const r = rig({ jobRunning: async () => true });
    await codeOf(r.svc.evaluate(makeCtx(r, 'm009-backlog-schema', UAT)));
    expect(r.rows).toHaveLength(1);
    expect(r.rows[0].action).toBe('MIGRATION_APPLY_REFUSED');
    expect(r.rows[0].body.reason).toBe('JOB_RUNNING');
    expect(JSON.stringify(r.rows[0].body)).not.toMatch(/password|postgres:\/\//i);
  });

  it('audit-first: a failing start entry aborts with AUDIT_FAILED and keeps the plan usable', async () => {
    const r = rig({}, true);
    const ctx = makeCtx(r, 'm009-backlog-schema', UAT);
    expect(await codeOf(r.svc.evaluate(ctx))).toBe('AUDIT_FAILED');
    expect(await codeOf(r.plans.validate({ ...ctx.request, migrationId: ctx.descriptor.id, kind: 'apply',
      database: UAT.database, userId: 'u1', liveFingerprint: async () => 'fp' }).then(() => undefined))).toBe('OK');
  });
});
