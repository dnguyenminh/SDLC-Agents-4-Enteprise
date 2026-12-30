/**
 * SA4E-479 — VectorExecutor: `v467-vector-migrate` (legacy bytea -> pgvector) with its scoped
 * rollback (D7). Runs the same bodies as `kb:vector:migrate|rollback`, under the existing vector
 * advisory lock. A second apply with nothing pending is a no-op (0 changes, no REINDEX).
 */
import type {
  ApplyResult, ExecContext, JobSink, MigrationExecutor, PlanEffects, VerifyResult,
} from '../../models/ExecutorContract.js';
import type { MigrationStatus } from '../../models/MigrationStatus.js';
import { buildEffects, fingerprintOf, requireConnection } from '../support/effects.js';
import { migrateDdlStatements } from './migrate/migrate-apply.js';
import { resolveMigrateOptions, runVectorMigration } from './migrate/migrate-run.js';
import { ROLLBACK_STATEMENTS } from './rollback/rollback-scope.js';
import { runVectorRollback } from './rollback/rollback-run.js';
import { sinkLogger, vectorPreflight, withVectorLock } from './vector-context.js';
import { readVectorMigrateState, vectorMigrateChanges, vectorMigrateStatus, type VectorMigrateState } from './vector-state.js';

/** Planned steps of the forward migration for a state. */
function migrateSteps(s: VectorMigrateState): string[] {
  const steps = s.schemaPresent ? [] : [...migrateDdlStatements()];
  if (s.pendingRows > 0) steps.push(`UPSERT ${s.pendingRows} legacy row(s) into knowledge_vectors`);
  if (s.pendingRows > 0 || !s.indexPresent) steps.push('CREATE or REINDEX idx_kv_embedding_hnsw; ANALYZE knowledge_vectors');
  return steps;
}

/** Executor of the vector migration and its rollback. */
export class VectorExecutor implements MigrationExecutor {
  /** Read-only plan: provenance state + the CLI dry-run report. */
  async plan(ctx: ExecContext): Promise<PlanEffects> {
    const { conn, engine } = await vectorPreflight(ctx, false);
    const state = await readVectorMigrateState(conn.client);
    const report = await runVectorMigration(conn, { apply: false, engine, options: resolveMigrateOptions(ctx.env) });
    return buildEffects({
      statements: migrateSteps(state), changes: vectorMigrateChanges(state), report: { state, ...report },
      warnings: state.pendingRows > 0 ? ['rewrites vector rows in batches; the HNSW build can lock writes'] : [],
    });
  }

  /** Apply under the vector lock; nothing pending = no-op. */
  async apply(ctx: ExecContext, sink: JobSink): Promise<ApplyResult> {
    const { conn, engine } = await vectorPreflight(ctx, true);
    const changes = vectorMigrateChanges(await readVectorMigrateState(conn.client));
    if (changes === 0) return { changes: 0, cancelled: false, report: { skipped: 'nothing pending' } };
    const report = await withVectorLock(ctx, () => runVectorMigration(conn, {
      apply: true, engine, options: resolveMigrateOptions(ctx.env), logger: sinkLogger(sink),
    }));
    sink.progress(1, 1);
    return { changes, cancelled: false, report };
  }

  /** Read-only verify from the provenance state. */
  async verify(ctx: ExecContext): Promise<VerifyResult> {
    const state = await readVectorMigrateState(requireConnection(ctx));
    const status = vectorMigrateStatus(state);
    return { ok: status === 'applied', status, report: { ...state } };
  }

  /** Read-only rollback plan (the scoped statements + live-row count). */
  async rollbackPlan(ctx: ExecContext): Promise<PlanEffects> {
    const { conn, engine } = await vectorPreflight(ctx, false);
    const report = await runVectorRollback(conn, { apply: false, engine, env: ctx.env });
    const warnings = report.preservedLiveRows > 0 && !report.preserveLive
      ? [`${report.preservedLiveRows} live row(s) not owned by SA4E-467: apply will refuse unless KB_VECTOR_ROLLBACK_PRESERVE_LIVE=1`] : [];
    return buildEffects({ statements: ROLLBACK_STATEMENTS, report, warnings });
  }

  /** Apply the scoped rollback under the vector lock. */
  async rollbackApply(ctx: ExecContext, sink: JobSink): Promise<ApplyResult> {
    const { conn, engine } = await vectorPreflight(ctx, true);
    const report = await withVectorLock(ctx, () => runVectorRollback(conn, { apply: true, engine, env: ctx.env }));
    sink.log(`rollback executed ${report.executed.length} statement(s), deleted ${report.deletedRows ?? 0} row(s)`);
    sink.progress(1, 1);
    return { changes: Math.max(0, Number(report.deletedRows ?? 0) + report.executed.length - 1), cancelled: false, report };
  }

  /** Fingerprint of the provenance state. */
  async stateFingerprint(ctx: ExecContext): Promise<string> {
    return fingerprintOf(await readVectorMigrateState(requireConnection(ctx)));
  }

  /** Live status. */
  async status(ctx: ExecContext): Promise<MigrationStatus> {
    return vectorMigrateStatus(await readVectorMigrateState(requireConnection(ctx)));
  }
}
