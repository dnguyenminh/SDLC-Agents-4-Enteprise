/**
 * SA4E-479 FEAT-003 — the mutating route of the Migrations console: apply and rollback-apply
 * (FSD UC-03, UC-05). The guard chain (checks 6-14) runs first and audits every refusal; only a
 * passing chain starts the background job (202 {jobId}). The synthetic env of the job is the
 * guard-passed env plus the project scope of the backlog family (TDD D2, D-SEC-02).
 */
import { randomUUID } from 'node:crypto';
import type pino from 'pino';
import type { GuardContext, GuardPass, GuardRequest } from '../../../modules/memory/migrations/console/models/GuardContext.js';
import type { JobKind } from '../../../modules/memory/migrations/console/models/JobRecord.js';
import type { MigrationDescriptor } from '../../../modules/memory/migrations/console/models/MigrationDescriptor.js';
import type { TargetInfo } from '../../../modules/memory/migrations/console/models/MigrationStatus.js';
import { ApplyRequestSchema } from '../../../modules/memory/migrations/console/models/api-schemas.js';
import { getDescriptor } from '../../../modules/memory/migrations/console/registry/MigrationRegistry.js';
import type { ConsoleUser } from './migrations-auth.js';
import { jsonBodyOrThrow, jsonResponse, parseOrThrow } from './migrations-errors.js';
import { syntheticEnv, withProjectScope } from './migrations-context.js';
import { assertEngineSupported, assertRollbackSupported, parseMigrationId } from './migrations-handlers-plan.js';
import type { MigrationConsoleServices } from './migrations-services.js';

/** Apply kind: the forward migration or the vector rollback (same guards, own plan hash). */
export type ApplyKind = Exclude<JobKind, 'backup'>;

/** `POST /:id/apply` and `POST /:id/rollback/apply` — guard chain, then 202 {jobId}. */
export async function applyMigration(
  c: any, logger: pino.Logger, svc: MigrationConsoleServices, user: ConsoleUser,
  kind: ApplyKind, projectId: string,
): Promise<Response> {
  const body = parseOrThrow<GuardRequest>(ApplyRequestSchema, await jsonBodyOrThrow(c));
  const prepared = await prepareApply(svc, kind, c.req.param('id'));
  const pass = await svc.guard.evaluate(guardContextOf(svc, prepared, body, user, kind, projectId));
  await startJob(logger, svc, prepared, kind, body, pass, user, projectId);
  return jsonResponse({ jobId: prepared.jobId }, 202);
}

/** Everything resolved before the guard chain runs. */
interface PreparedApply {
  readonly jobId: string;
  readonly descriptor: MigrationDescriptor;
  readonly target: TargetInfo;
}

/** Parse + registry + engine checks; the 405/400/503 refusals happen before any audit. */
async function prepareApply(
  svc: MigrationConsoleServices, kind: ApplyKind, rawId: string,
): Promise<PreparedApply> {
  const descriptor = getDescriptor(parseMigrationId(rawId));
  if (kind === 'rollback') assertRollbackSupported(descriptor);
  const target = await svc.resolveTarget();
  assertEngineSupported(descriptor, target.engine);
  return { jobId: randomUUID(), descriptor, target };
}

/** Assemble the guard context; `liveFingerprint` re-measures the state at apply time (check 9). */
function guardContextOf(
  svc: MigrationConsoleServices, prepared: PreparedApply, body: GuardRequest,
  user: ConsoleUser, kind: ApplyKind, projectId: string,
): GuardContext {
  const { descriptor, target, jobId } = prepared;
  return {
    descriptor, kind, target, jobId,
    user: { userId: user.userId, username: user.username, ip: user.ip, impersonating: user.impersonating },
    request: body,
    liveFingerprint: () => liveFingerprintOf(svc, descriptor, target, user, projectId),
  };
}

/** Recompute the live state fingerprint of the migration (input of the plan-hash check). */
async function liveFingerprintOf(
  svc: MigrationConsoleServices, descriptor: MigrationDescriptor, target: TargetInfo,
  user: ConsoleUser, projectId: string,
): Promise<string> {
  const env = syntheticEnv(descriptor, target, user.username, projectId);
  const opened = await svc.openContext(target, env, new AbortController().signal);
  try {
    return await svc.createExecutor(descriptor).stateFingerprint(opened.ctx);
  } finally {
    await opened.close();
  }
}

/** Start the background job with the guard-passed env; a start failure is logged, then surfaced. */
async function startJob(
  logger: pino.Logger, svc: MigrationConsoleServices, prepared: PreparedApply, kind: ApplyKind,
  body: GuardRequest, pass: GuardPass, user: ConsoleUser, projectId: string,
): Promise<void> {
  const { descriptor, target, jobId } = prepared;
  const env = withProjectScope(pass.env, descriptor, projectId);
  try {
    await svc.runner.start({
      jobId, descriptor, kind, executor: svc.createExecutor(descriptor),
      planHash: pass.plan.planHash, backupId: body.backupId ?? null,
      actor: { userId: user.userId, username: user.username, ip: user.ip },
      open: (signal) => svc.openContext(target, env, signal),
    });
  } catch (err) {
    // The chain passed (plan consumed, MIGRATION_APPLY_START audited); a start failure is a race
    // — log it, surface the code, the operator re-plans.
    logger.error({ err, jobId, migrationId: descriptor.id }, 'migration job failed to start after the guard chain passed');
    throw err;
  }
}