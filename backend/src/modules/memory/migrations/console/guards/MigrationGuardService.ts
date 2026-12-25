/**
 * SA4E-479 — MigrationGuardService: the guard chain of TDD section 4 (checks 6 to 14).
 * Checks 1 to 5 (auth, RBAC, CSRF, rate limit, zod) run in the route layer (FEAT-003).
 * Order is fixed; the first failure stops the chain, writes MIGRATION_APPLY_REFUSED and rethrows.
 * Check 13 re-runs the UNCHANGED CLI guards on a synthetic env, so a bug in 1 to 12 cannot bypass them.
 */
import { ConsoleError } from '../models/ConsoleError.js';
import type { GuardContext, GuardPass } from '../models/GuardContext.js';
import type { MigrationId } from '../models/MigrationDescriptor.js';
import type { PlanRecord } from '../models/PlanRecord.js';
import type { MigrationAudit } from '../audit/MigrationAudit.js';
import type { PlanService } from '../plan/PlanService.js';
import { supportsEngine } from '../registry/MigrationRegistry.js';
import { buildGateEnv } from './GateEnvBuilder.js';
import { getGateFamily } from './GateFamily.js';

/** Collaborators of the chain (ports, so each can be faked in tests). */
export interface GuardDeps {
  readonly plans: PlanService;
  readonly audit: MigrationAudit;
  /** Is a job (or a CLI vector run) holding the lock? */
  jobRunning(): Promise<boolean>;
  isApplied(id: MigrationId): Promise<boolean>;
  /** Effective `allowUiProdMigrations` for the target. */
  optInAllowed(isProduction: boolean): boolean;
  /** @throws ConsoleError BACKUP_REQUIRED unless a valid, unchanged backup exists. */
  verifyBackup(backupId: string | undefined, database: string): Promise<void>;
}

/** Evaluates the chain for one apply or rollback attempt. */
export class MigrationGuardService {
  constructor(private readonly deps: GuardDeps) {}

  /**
   * Run checks 6 to 14.
   * @returns the synthetic env for the executor and the consumed plan
   * @throws ConsoleError with the documented code at the first failing check
   */
  async evaluate(ctx: GuardContext): Promise<GuardPass> {
    try {
      return await this.run(ctx);
    } catch (err) {
      if (err instanceof ConsoleError && err.code !== 'AUDIT_FAILED') await this.refuse(ctx, err);
      throw err;
    }
  }

  /** The chain, in the order of the TDD table. */
  private async run(ctx: GuardContext): Promise<GuardPass> {
    this.checkUserAndKind(ctx);
    await this.checkEnginePrereqs(ctx);
    if (await this.deps.jobRunning()) throw new ConsoleError('JOB_RUNNING', 'another migration job is running');
    const plan = await this.checkPlan(ctx);
    await this.checkProduction(ctx);
    const env = this.checkCliGates(ctx);
    await this.auditStart(ctx, plan);
    this.deps.plans.consume(plan.planId);
    return { env, plan };
  }

  /** Impersonation and rollback support. */
  private checkUserAndKind(ctx: GuardContext): void {
    if (ctx.user.impersonating) throw new ConsoleError('IMPERSONATION_NOT_ALLOWED', 'migrations cannot run while impersonating');
    if (ctx.kind === 'rollback' && ctx.descriptor.rollback === null) {
      throw new ConsoleError('ROLLBACK_NOT_SUPPORTED', `${ctx.descriptor.id} has no rollback`);
    }
  }

  /** Check 7: engine support and prerequisites. */
  private async checkEnginePrereqs(ctx: GuardContext): Promise<void> {
    if (!supportsEngine(ctx.descriptor, ctx.target.engine)) {
      throw new ConsoleError('ENGINE_NOT_SUPPORTED', `${ctx.descriptor.id} needs PostgreSQL`);
    }
    for (const id of ctx.descriptor.prerequisites) {
      if (!(await this.deps.isApplied(id))) throw new ConsoleError('PREREQUISITE_NOT_MET', `requires ${id}`, { missing: id });
    }
  }

  /** Check 9: plan exists, bound, unexpired, hash equal, live state unchanged. */
  private checkPlan(ctx: GuardContext): Promise<PlanRecord> {
    return this.deps.plans.validate({
      ...ctx.request, migrationId: ctx.descriptor.id, kind: ctx.kind,
      database: ctx.target.database, userId: ctx.user.userId, liveFingerprint: ctx.liveFingerprint,
    });
  }

  /** Checks 10 to 12 (production only). */
  private async checkProduction(ctx: GuardContext): Promise<void> {
    if (!ctx.target.isProduction) return;
    if (!this.deps.optInAllowed(true)) throw new ConsoleError('PROD_UI_DISABLED', 'allowUiProdMigrations is off');
    await this.deps.verifyBackup(ctx.request.backupId, ctx.target.database);
    if (ctx.request.confirmDatabase !== ctx.target.database) {
      throw new ConsoleError('CONFIRMATION_MISMATCH', 'typed database name does not match the target');
    }
  }

  /**
   * Check 13: the family's own CLI guards on the synthetic env.
   * SQLite has no database allow-list, so only the write guards apply there.
   */
  private checkCliGates(ctx: GuardContext): Record<string, string> {
    const family = getGateFamily(ctx.descriptor.gateFamily);
    const env = buildGateEnv(family, {
      database: ctx.target.database, isProduction: ctx.target.isProduction,
      backupVerified: true, appliedBy: ctx.user.username, backupRef: ctx.request.backupId,
    });
    const target = ctx.target.engine === 'postgresql' ? family.checkTarget(env, ctx.target.database) : null;
    const res = target && !target.ok ? target : family.checkWrite(env);
    if (!res.ok) throw new ConsoleError(res.code ?? 'CLI_GUARD_FAILED', res.reason ?? 'refused by the CLI guard');
    return env;
  }

  /** Check 14: audit-first. A failure aborts the apply (BR-09). */
  private async auditStart(ctx: GuardContext, plan: PlanRecord): Promise<void> {
    await this.deps.audit.record(this.actor(ctx), 'MIGRATION_APPLY_START', {
      migrationId: ctx.descriptor.id, planHash: plan.planHash, jobId: ctx.jobId,
      backupId: ctx.request.backupId ?? null, impersonating: false,
    });
  }

  /** Write the refusal entry: reason code only. */
  private async refuse(ctx: GuardContext, err: ConsoleError): Promise<void> {
    await this.deps.audit.record(this.actor(ctx), 'MIGRATION_APPLY_REFUSED', {
      migrationId: ctx.descriptor.id, planHash: ctx.request.planHash, reason: err.code,
      impersonating: ctx.user.impersonating,
    });
  }

  private actor(ctx: GuardContext): { userId: string; username: string; ip: string } {
    const { userId, username, ip } = ctx.user;
    return { userId, username, ip };
  }
}
