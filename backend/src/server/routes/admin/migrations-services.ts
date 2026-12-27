/**
 * SA4E-479 FEAT-003 — composition root of the Migrations console routes.
 * Wires the committed console services (store, lock, runner, plans, guards, audit, backups) over
 * one DatabaseAdapter. Every collaborator is an injected port with a production default, so the
 * route tests can fake the target, the opt-in, the executor and the context opener (the prod-
 * classification scenarios cannot run against SQLite).
 */
import type { Logger } from 'pino';
import type { DatabaseAdapter } from '../../../database/adapters/DatabaseAdapter.js';
import { getDbAdapter } from '../../../admin/db/core.js';
import type { ExecEnv, MigrationExecutor } from '../../../modules/memory/migrations/console/models/ExecutorContract.js';
import type { MigrationDescriptor } from '../../../modules/memory/migrations/console/models/MigrationDescriptor.js';
import type { TargetInfo } from '../../../modules/memory/migrations/console/models/MigrationStatus.js';
import type { OpenedContext } from '../../../modules/memory/migrations/console/models/JobRunnerTypes.js';
import type { AuditSink } from '../../../modules/memory/migrations/console/audit/MigrationAudit.js';
import { MigrationAudit } from '../../../modules/memory/migrations/console/audit/MigrationAudit.js';
import { adminAuditSink } from '../../../modules/memory/migrations/console/audit/adminAuditSink.js';
import { auditResultWith } from '../../../modules/memory/migrations/console/jobs/auditResult.js';
import { JobLock } from '../../../modules/memory/migrations/console/jobs/JobLock.js';
import { JobRunner } from '../../../modules/memory/migrations/console/jobs/JobRunner.js';
import { JobStore } from '../../../modules/memory/migrations/console/jobs/JobStore.js';
import { PlanService } from '../../../modules/memory/migrations/console/plan/PlanService.js';
import { PlanStore } from '../../../modules/memory/migrations/console/plan/PlanStore.js';
import { MigrationGuardService } from '../../../modules/memory/migrations/console/guards/MigrationGuardService.js';
import { BackupCapability } from '../../../modules/memory/migrations/console/backup/BackupCapability.js';
import { BackupRepository } from '../../../modules/memory/migrations/console/backup/BackupRepository.js';
import { BackupService } from '../../../modules/memory/migrations/console/backup/BackupService.js';
import { createExecutor } from '../../../modules/memory/migrations/console/executors/MigrationExecutor.js';
import { getDescriptor, supportsEngine } from '../../../modules/memory/migrations/console/registry/MigrationRegistry.js';
import { resolveTarget } from '../../../modules/memory/migrations/console/target/TargetResolver.js';
import { isUiMigrationAllowed } from '../../../modules/memory/migrations/console/settings/ProdOptIn.js';
import { openExecContext, resolveBackupDir } from './migrations-context.js';

/** Injectable ports of the composition root (all optional; defaults are the production wiring). */
export interface MigrationServicesDeps {
  readonly db?: DatabaseAdapter;
  readonly logger?: Logger;
  readonly backupDir?: string;
  readonly now?: () => number;
  readonly ssePollMs?: number;
  readonly resolveTarget?: () => Promise<TargetInfo>;
  readonly optInAllowed?: (isProduction: boolean) => boolean;
  readonly createExecutor?: (descriptor: MigrationDescriptor) => MigrationExecutor;
  readonly openContext?: (target: TargetInfo, env: ExecEnv, signal: AbortSignal) => Promise<OpenedContext>;
  readonly auditSink?: AuditSink;
}

/** The wired services one route module tree shares. */
export interface MigrationConsoleServices {
  readonly db: DatabaseAdapter;
  readonly jobs: JobStore;
  readonly lock: JobLock;
  readonly runner: JobRunner;
  readonly plans: PlanService;
  readonly guard: MigrationGuardService;
  readonly audit: MigrationAudit;
  readonly backups: BackupService;
  readonly backupRepo: BackupRepository;
  readonly backupDir: string;
  readonly ssePollMs: number;
  readonly resolveTarget: () => Promise<TargetInfo>;
  readonly optInAllowed: (isProduction: boolean) => boolean;
  readonly createExecutor: (descriptor: MigrationDescriptor) => MigrationExecutor;
  readonly openContext: (target: TargetInfo, env: ExecEnv, signal: AbortSignal) => Promise<OpenedContext>;
}

/** The wired pieces before the guard (which closes back over the finished services). */
interface ServiceParts {
  readonly db: DatabaseAdapter;
  readonly jobs: JobStore;
  readonly lock: JobLock;
  readonly audit: MigrationAudit;
  readonly plans: PlanService;
  readonly backupRepo: BackupRepository;
  readonly backups: BackupService;
  readonly backupDir: string;
  readonly ssePollMs: number;
  readonly resolveTarget: () => Promise<TargetInfo>;
  readonly optInAllowed: (isProduction: boolean) => boolean;
  readonly createExecutor: (descriptor: MigrationDescriptor) => MigrationExecutor;
  readonly openContext: (target: TargetInfo, env: ExecEnv, signal: AbortSignal) => Promise<OpenedContext>;
}

/** Instantiate every collaborator over one adapter (production defaults where not injected). */
function buildParts(deps: MigrationServicesDeps): ServiceParts {
  const db = deps.db ?? getDbAdapter();
  const backupDir = deps.backupDir ?? resolveBackupDir();
  const backupRepo = new BackupRepository(db);
  return {
    db, jobs: new JobStore(db), lock: new JobLock(),
    audit: new MigrationAudit(deps.auditSink ?? adminAuditSink),
    plans: new PlanService(new PlanStore(deps.now), deps.now),
    backupRepo,
    backups: new BackupService({ repo: backupRepo, capability: new BackupCapability(), dir: backupDir, now: deps.now }),
    backupDir, ssePollMs: deps.ssePollMs ?? 2000,
    resolveTarget: deps.resolveTarget ?? (() => resolveTarget(db)),
    optInAllowed: deps.optInAllowed ?? ((isProduction: boolean) => isUiMigrationAllowed(isProduction)),
    createExecutor: deps.createExecutor ?? createExecutor,
    openContext: deps.openContext ?? ((t, env, signal) => openExecContext(db, t, env, signal)),
  };
}

/**
 * The guard chain wiring. `getServices` closes over the finished services (the prerequisite
 * check measures the live target); the backup engine comes from a fresh target resolution —
 * check 11 only runs for production applies, so the extra resolution is rare.
 */
function buildGuard(parts: ServiceParts, getServices: () => MigrationConsoleServices): MigrationGuardService {
  return new MigrationGuardService({
    plans: parts.plans, audit: parts.audit,
    jobRunning: () => Promise.resolve(parts.lock.isHeld()),
    isApplied: (id) => isAppliedOnTarget(getServices(), id),
    optInAllowed: parts.optInAllowed,
    verifyBackup: async (backupId, database) => {
      await parts.backups.verifyForApply(backupId, database, (await parts.resolveTarget()).engine);
    },
  });
}

/** Build the console services over one adapter (the routes call this once per mount). */
export function createMigrationServices(deps: MigrationServicesDeps = {}): MigrationConsoleServices {
  const parts = buildParts(deps);
  let services: MigrationConsoleServices | null = null;
  const guard = buildGuard(parts, () => services as MigrationConsoleServices);
  services = {
    db: parts.db, jobs: parts.jobs, lock: parts.lock,
    runner: new JobRunner(parts.jobs, parts.lock, auditResultWith(parts.audit)),
    plans: parts.plans, guard, audit: parts.audit, backups: parts.backups,
    backupRepo: parts.backupRepo, backupDir: parts.backupDir, ssePollMs: parts.ssePollMs,
    resolveTarget: parts.resolveTarget, optInAllowed: parts.optInAllowed,
    createExecutor: parts.createExecutor, openContext: parts.openContext,
  };
  return services;
}

/** Is a prerequisite migration `applied` on the current target? (guard check 7) */
export async function isAppliedOnTarget(svc: MigrationConsoleServices, id: string): Promise<boolean> {
  const descriptor = getDescriptor(id);
  const target = await svc.resolveTarget();
  if (!supportsEngine(descriptor, target.engine)) return false;
  const signal = new AbortController().signal;
  const opened = await svc.openContext(target, {}, signal);
  try {
    return (await svc.createExecutor(descriptor).status(opened.ctx)) === 'applied';
  } finally {
    await opened.close();
  }
}