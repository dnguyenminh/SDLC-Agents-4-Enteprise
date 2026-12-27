/**
 * SA4E-479 — VectorDrainExecutor: `v467-vector-drain`, the bounded VECTOR_EMBEDDING drain of
 * `kb:vector:drain` under the vector advisory lock. Cancel is cooperative between batches;
 * the REINDEX after the drain is not interrupted.
 */
import type {
  ApplyResult, ExecContext, JobSink, MigrationExecutor, PlanEffects, VerifyResult,
} from '../../models/ExecutorContract.js';
import type { MigrationStatus } from '../../models/MigrationStatus.js';
import { buildEffects, fingerprintOf, requireConnection } from '../support/effects.js';
import { resolveDrainOptions, runVectorDrain } from './drain/drain-run.js';
import { countCandidates, countStaleVectorRows } from './drain/drain-tasks.js';
import { sinkLogger, vectorPreflight, withVectorLock } from './vector-context.js';

/** Candidate counts + stale rows (cheap, READ ONLY). */
async function drainState(ctx: ExecContext) {
  const conn = { client: requireConnection(ctx) };
  return { candidates: await countCandidates(conn), staleRows: await countStaleVectorRows(conn) };
}

/** Executor of the vector drain. */
export class VectorDrainExecutor implements MigrationExecutor {
  /** Read-only plan: the drain PLAN report (prediction, no write). */
  async plan(ctx: ExecContext): Promise<PlanEffects> {
    const { conn, engine } = await vectorPreflight(ctx, false);
    const report = await runVectorDrain(conn, { apply: false, engine, options: resolveDrainOptions(ctx.env, process.cwd()) });
    const changes = Math.min(Number(report.limit), Number(report.skipped));
    const totalPending = Number(report.candidates?.all ?? changes);
    const warnings = [...(report.warnings ?? [])];
    if (totalPending > changes && changes > 0) {
      warnings.push(`Bounded batch: this run processes up to ${changes} of ${totalPending} pending vector task(s) (${totalPending - changes} will remain for the next run).`);
    }
    return buildEffects({
      statements: changes > 0 ? [`EMBED up to ${changes} of ${totalPending} pending VECTOR_EMBEDDING task(s) (scope ${report.scope})`, 'REINDEX idx_kv_embedding_hnsw; ANALYZE knowledge_vectors'] : [],
      changes, report, warnings,
    });
  }

  /** Apply under the vector lock with batch progress and cooperative cancel. */
  async apply(ctx: ExecContext, sink: JobSink): Promise<ApplyResult> {
    const { conn, engine } = await vectorPreflight(ctx, true);
    const options = resolveDrainOptions(ctx.env, process.cwd());
    const report = await withVectorLock(ctx, () => runVectorDrain(conn, {
      apply: true, engine, options, logger: sinkLogger(sink), signal: ctx.signal,
      onBatch: (claimed, limit) => sink.progress(claimed, limit),
    }));
    const done = Number(report.completed) + Number(report.deadLettered);
    const after = await drainState(ctx);
    const left = after.candidates.all;
    sink.log(left === 0
      ? `Done: ${done} task(s) processed · 0 pending remaining (status is now Applied).`
      : `Batch finished: ${done} task(s) processed · ${left} pending vector task(s) remaining — run Plan → Apply again to continue draining.`);
    return { changes: done, cancelled: ctx.signal.aborted, report };
  }

  /** Verify: nothing left to drain in the default scope. */
  async verify(ctx: ExecContext): Promise<VerifyResult> {
    const state = await drainState(ctx);
    const ok = state.candidates.all === 0;
    return { ok, status: ok ? 'applied' : 'not-applied', report: state };
  }

  /** Fingerprint of the candidate counts. */
  async stateFingerprint(ctx: ExecContext): Promise<string> {
    return fingerprintOf(await drainState(ctx));
  }

  /** Live status: applied when no candidate is pending. */
  async status(ctx: ExecContext): Promise<MigrationStatus> {
    return (await drainState(ctx)).candidates.all === 0 ? 'applied' : 'not-applied';
  }
}
