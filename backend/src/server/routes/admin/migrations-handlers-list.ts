/**
 * SA4E-479 FEAT-003 — `GET /api/admin/migrations` (FSD UC-01, TDD 6.3). One response carries the
 * target banner, the effective prod opt-in, the backup panel, the 8 registry rows (status,
 * applied-at, prerequisites, risk, engines, rollback, actions), the audit-pending flag and the
 * in-flight job (a page reload resumes progress, TDD 10). Fail-closed: an unidentifiable target
 * is 503 TARGET_UNKNOWN, an unreadable ledger/state is 503 LEDGER_UNREADABLE (BR-03).
 */
import type { DatabaseAdapter } from '../../../database/adapters/DatabaseAdapter.js';
import type { ExecContext } from '../../../modules/memory/migrations/console/models/ExecutorContract.js';
import { ConsoleError } from '../../../modules/memory/migrations/console/models/ConsoleError.js';
import type { MigrationDescriptor } from '../../../modules/memory/migrations/console/models/MigrationDescriptor.js';
import type { MigrationStatus, TargetInfo } from '../../../modules/memory/migrations/console/models/MigrationStatus.js';
import { ListResponseSchema } from '../../../modules/memory/migrations/console/models/api-schemas.js';
import { MIGRATION_REGISTRY } from '../../../modules/memory/migrations/console/registry/MigrationRegistry.js';
import { readLedger } from '../../../modules/memory/migrations/console/executors/support/schema-probe.js';
import { jsonResponse, validatedBody } from './migrations-errors.js';
import { backupSummary } from './migrations-handlers-backup.js';
import { jobResponse } from './migrations-handlers-jobs.js';
import type { MigrationConsoleServices } from './migrations-services.js';

/** Ledger versions whose applied_at fills a row's appliedAt (chunk 010+020, generation 022). */
const LEDGER_VERSIONS_BY_ID: Readonly<Record<string, readonly number[]>> = {
  'm010-chunk-schema': [10, 20],
  'm022-generation-tables': [22],
};

/** All ledger versions probed for the list (one query). */
const ALL_LEDGER_VERSIONS = [10, 20, 22] as const;

/** The list endpoint: validate the whole body against ListResponseSchema before sending. */
export async function listResponse(svc: MigrationConsoleServices): Promise<Response> {
  const target = await svc.resolveTarget();
  const body = {
    target,
    setting: { allowUiProdMigrations: svc.optInAllowed(target.isProduction) },
    backup: await backupSummary(svc, target),
    migrations: await migrationRows(svc, target),
    auditPending: svc.runner.auditPendingJobs().length > 0,
    activeJob: await activeJobResponse(svc),
  };
  return jsonResponse(validatedBody(ListResponseSchema, body));
}

/** The 8 registry rows; any state-probe failure fails the whole list closed (LEDGER_UNREADABLE). */
async function migrationRows(svc: MigrationConsoleServices, target: TargetInfo): Promise<unknown[]> {
  const appliedAt = await appliedAtByLedger(svc.db);
  const opened = await svc.openContext(target, {}, new AbortController().signal);
  try {
    const rows: unknown[] = [];
    for (const descriptor of MIGRATION_REGISTRY) {
      rows.push(await rowFor(svc, descriptor, target, opened.ctx, appliedAt));
    }
    return rows;
  } finally {
    await opened.close();
  }
}

/** One registry row: live status (failed jobs override an unapplied state) + static fields. */
async function rowFor(
  svc: MigrationConsoleServices, descriptor: MigrationDescriptor, target: TargetInfo,
  ctx: ExecContext, appliedAt: Map<string, string>,
): Promise<Record<string, unknown>> {
  const status = await statusOf(svc, descriptor, target, ctx);
  const latest = await svc.jobs.latestFor(descriptor.id);
  const failed = status !== 'applied' && latest !== null && ['failed', 'interrupted'].includes(latest.state);
  const supported = descriptor.engines.includes(target.engine);
  return {
    id: descriptor.id, story: descriptor.story, description: descriptor.description,
    status: failed ? 'failed' : status, appliedAt: appliedAt.get(descriptor.id) ?? null,
    prerequisites: [...descriptor.prerequisites], risk: descriptor.risk, engines: [...descriptor.engines],
    rollback: descriptor.rollback !== null,
    actions: supported ? actionsFor(descriptor) : [],
  };
}

/** Live status of one migration; an unsupported engine reads `not-applied` (TDD 3.1). */
async function statusOf(
  svc: MigrationConsoleServices, descriptor: MigrationDescriptor, target: TargetInfo, ctx: ExecContext,
): Promise<MigrationStatus> {
  if (!descriptor.engines.includes(target.engine)) return 'not-applied';
  try {
    return await svc.createExecutor(descriptor).status(ctx);
  } catch (err) {
    throw new ConsoleError('LEDGER_UNREADABLE', `cannot read the state of ${descriptor.id}`, { cause: (err as Error).message });
  }
}

/** Actions the UI may offer for an engine-supported id (rollback only with a tested one, D7). */
function actionsFor(descriptor: MigrationDescriptor): string[] {
  return descriptor.rollback !== null
    ? ['plan', 'apply', 'verify', 'rollback']
    : ['plan', 'apply', 'verify'];
}

/** appliedAt per registry id from one ledger query (empty map when the ledger is absent). */
async function appliedAtByLedger(db: DatabaseAdapter): Promise<Map<string, string>> {
  const rows = await readLedger(db, ALL_LEDGER_VERSIONS);
  const byVersion = new Map(rows.map((r) => [r.version, r.applied_at]));
  const out = new Map<string, string>();
  for (const [id, versions] of Object.entries(LEDGER_VERSIONS_BY_ID)) {
    const stamps = versions.map((v) => byVersion.get(v)).filter((s): s is string => s !== undefined);
    if (stamps.length > 0) out.set(id, stamps.sort().at(-1) as string);
  }
  return out;
}

/** The in-flight job (queued/running), so a reload resumes progress (TDD 10). */
async function activeJobResponse(svc: MigrationConsoleServices): Promise<Record<string, unknown> | null> {
  const active = await svc.jobs.findByStates(['queued', 'running']);
  return active.length > 0 ? jobResponse(active[0]!) : null;
}