/**
 * SA4E-479 — ControlledVersionExecutor: versions 9, 11 and 22 through `runControlledMigration`
 * (the only path to a controlled version). Runs on SQLite and PostgreSQL via `DatabaseAdapter`.
 */
import { runControlledMigration } from '../../../controlled-migrations.js';
import { ConsoleError } from '../../models/ConsoleError.js';
import type {
  ApplyResult, ExecContext, JobSink, MigrationExecutor, PlanEffects, VerifyResult,
} from '../../models/ExecutorContract.js';
import type { MigrationStatus } from '../../models/MigrationStatus.js';
import { buildEffects, fingerprintOf, statusFromItems } from '../support/effects.js';
import { readLedger } from '../support/schema-probe.js';
import { CONTROLLED_LEDGER_VERSIONS, CONTROLLED_PROBES, type ControlledProbe } from './controlled-probes.js';

/** Executor of one controlled version. */
export class ControlledVersionExecutor implements MigrationExecutor {
  /** @param version controlled version (9, 11 or 22) @throws ConsoleError UNKNOWN_MIGRATION */
  constructor(private readonly version: number) {
    if (!CONTROLLED_PROBES[version]) throw new ConsoleError('UNKNOWN_MIGRATION', `no probe for controlled version ${version}`);
  }

  /** Probe the live state of the version. */
  private probe(ctx: ExecContext): Promise<ControlledProbe> {
    return CONTROLLED_PROBES[this.version](ctx.db);
  }

  /** Read-only plan: the pending steps plus the data changes. */
  async plan(ctx: ExecContext): Promise<PlanEffects> {
    const probe = await this.probe(ctx);
    const pending = probe.items.filter((i) => !i.present).map((i) => i.step);
    const statements = probe.dataChanges > 0 ? [...pending, `DELETE ${probe.dataChanges} duplicate row(s)`] : pending;
    return buildEffects({
      statements, warnings: pending.length > 0 ? probe.warnings : [],
      ledgerSnapshot: await readLedger(ctx.db, CONTROLLED_LEDGER_VERSIONS[this.version]),
      report: { version: this.version, steps: probe.items, dataChanges: probe.dataChanges },
    });
  }

  /** Apply the version (idempotent); short migrations are not cancellable. */
  async apply(ctx: ExecContext, sink: JobSink): Promise<ApplyResult> {
    const before = await this.plan(ctx);
    sink.log(`controlled version ${this.version}: ${before.changes} pending change(s)`);
    const result = await runControlledMigration(this.version, ctx.db, {
      appliedBy: ctx.env.KB_CHUNK_APPLIED_BY, backupRef: ctx.env.KB_CHUNK_BACKUP_REF,
    });
    sink.progress(1, 1);
    return { changes: before.changes, cancelled: false, report: { version: this.version, result: result as Record<string, unknown> } };
  }

  /** Read-only verify: every step present. */
  async verify(ctx: ExecContext): Promise<VerifyResult> {
    const probe = await this.probe(ctx);
    const status = statusFromItems(probe.items);
    return { ok: status === 'applied', status, report: { version: this.version, steps: probe.items } };
  }

  /** Fingerprint of the probed steps and data counts. */
  async stateFingerprint(ctx: ExecContext): Promise<string> {
    const probe = await this.probe(ctx);
    return fingerprintOf({ items: probe.items, dataChanges: probe.dataChanges });
  }

  /** Live status of the version. */
  async status(ctx: ExecContext): Promise<MigrationStatus> {
    return statusFromItems((await this.probe(ctx)).items);
  }
}
