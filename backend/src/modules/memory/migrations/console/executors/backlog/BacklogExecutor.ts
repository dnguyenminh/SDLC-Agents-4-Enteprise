/**
 * SA4E-479 — BacklogExecutor: `b468-backlog-drain`, the bounded re-queue / dead-letter drain of
 * `kb:backlog:drain`. Apply runs in passes of `batchSize` so a cancel lands on a pass boundary.
 * Every mutation needs a project scope (KB_BACKLOG_PROJECT in the ExecContext env).
 */
import type {
  ApplyResult, ExecContext, JobSink, MigrationExecutor, PlanEffects, VerifyResult,
} from '../../models/ExecutorContract.js';
import type { MigrationStatus } from '../../models/MigrationStatus.js';
import { buildEffects, fingerprintOf } from '../support/effects.js';
import { drainOutput } from './backlog-output.js';
import { assertBacklogColumns, missingBacklogColumns } from './backlog-preflight.js';
import {
  assertOverflowFixDeployed, assertProjectScope, backlogDrainReport, resolveBacklogOptions, type BacklogOptions,
} from './backlog-run.js';

/** Actionable rows of the drain window (the plan's change count). */
function actionable(report: Record<string, any>, o: BacklogOptions): number {
  return Math.min(Number(report.candidates?.actionable ?? 0), o.limit);
}

/** Running totals of the passes. */
interface Totals { requeued: number; deadLettered: number; passes: number }

/** Executor of the backlog drain. */
export class BacklogExecutor implements MigrationExecutor {
  /** Read-only plan (the CLI `:plan` report). */
  async plan(ctx: ExecContext): Promise<PlanEffects> {
    assertOverflowFixDeployed();
    const o = resolveBacklogOptions(ctx.env);
    const report = await backlogDrainReport(ctx.db, o, false) as unknown as Record<string, any>;
    const changes = actionable(report, o);
    return buildEffects({
      statements: changes > 0 ? [`REQUEUE or DEAD-LETTER up to ${changes} FAILED task(s) (project ${o.projectScope || '<required>'})`] : [],
      changes, report: drainOutput(report, o, ctx.target.engine),
      warnings: o.projectScope ? [] : ['apply needs a project scope (KB_BACKLOG_PROJECT)'],
    });
  }

  /** One bounded pass; returns how many rows it touched. */
  private async pass(ctx: ExecContext, o: BacklogOptions, totals: Totals): Promise<number> {
    const r = await backlogDrainReport(ctx.db, { ...o, limit: Math.min(o.batchSize, o.limit - totals.requeued - totals.deadLettered) }, true);
    totals.requeued += r.requeued;
    totals.deadLettered += r.deadLettered;
    totals.passes += 1;
    return r.requeued + r.deadLettered;
  }

  /** Apply in passes until the limit, an empty pass or a cancel. */
  async apply(ctx: ExecContext, sink: JobSink): Promise<ApplyResult> {
    assertOverflowFixDeployed();
    const o = resolveBacklogOptions(ctx.env);
    assertProjectScope(o);
    await assertBacklogColumns(ctx.db);
    const totals: Totals = { requeued: 0, deadLettered: 0, passes: 0 };
    while (totals.requeued + totals.deadLettered < o.limit && !ctx.signal.aborted) {
      const touched = await this.pass(ctx, o, totals);
      sink.progress(totals.requeued + totals.deadLettered, o.limit);
      sink.log(`pass ${totals.passes}: ${touched} row(s) (requeued ${totals.requeued}, dead-lettered ${totals.deadLettered})`);
      if (touched === 0) break;
    }
    return { changes: totals.requeued + totals.deadLettered, cancelled: ctx.signal.aborted, report: { ...totals } };
  }

  /** Verify: schema ready and no actionable FAILED row left in the window. */
  async verify(ctx: ExecContext): Promise<VerifyResult> {
    const missing = await missingBacklogColumns(ctx.db);
    if (missing.length > 0) {
      return { ok: false, status: 'not-applied', report: { schemaReady: false, missing } };
    }
    const o = resolveBacklogOptions(ctx.env);
    const report = await backlogDrainReport(ctx.db, o, false) as unknown as Record<string, any>;
    const ok = actionable(report, o) === 0;
    return { ok, status: ok ? 'applied' : 'not-applied', report: { candidates: report.candidates } };
  }

  /** Fingerprint of the drain window (never crashes on bare schema). */
  async stateFingerprint(ctx: ExecContext): Promise<string> {
    const missing = await missingBacklogColumns(ctx.db);
    if (missing.length > 0) return fingerprintOf({ schemaReady: false, missing });
    const o = resolveBacklogOptions(ctx.env);
    const r = await backlogDrainReport(ctx.db, o, false) as unknown as Record<string, any>;
    return fingerprintOf({ candidates: r.candidates, failedByClass: r.failedByClass, pendingByType: r.pendingByType });
  }

  /** Live status. */
  async status(ctx: ExecContext): Promise<MigrationStatus> {
    return (await this.verify(ctx)).status;
  }
}
