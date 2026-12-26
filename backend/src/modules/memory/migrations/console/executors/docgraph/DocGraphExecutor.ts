/**
 * SA4E-479 — DocGraphExecutor: `g471-docgraph-backfill` (migration 011 + idempotent edge backfill)
 * through the same body as `kb:docgraph:backfill`. Cancel between projects. The list status uses
 * cheap edge / entry counts; plan and verify run the full read-only scan.
 */
import type {
  ApplyResult, ExecContext, JobSink, MigrationExecutor, PlanEffects, VerifyResult,
} from '../../models/ExecutorContract.js';
import type { MigrationStatus } from '../../models/MigrationStatus.js';
import { buildEffects, fingerprintOf } from '../support/effects.js';
import { tableExists } from '../support/schema-probe.js';
import { countEdges, runDocGraphCommand } from './docgraph-run.js';

/** Where the run happens (report header). */
function where(ctx: ExecContext) {
  return { database: ctx.target.database, schema: 'current' };
}

/** Executor of the doc-graph backfill. */
export class DocGraphExecutor implements MigrationExecutor {
  /** Read-only plan: what apply would insert. */
  async plan(ctx: ExecContext): Promise<PlanEffects> {
    const report = await runDocGraphCommand(ctx.db, { mode: 'plan' }, where(ctx)) as Record<string, any>;
    const changes = Number(report.edgesNew ?? 0);
    return buildEffects({ statements: changes > 0 ? [`INSERT ${changes} knowledge_graph_edges row(s)`] : [], changes, report });
  }

  /** Apply: 011 + backfill, project by project. */
  async apply(ctx: ExecContext, sink: JobSink): Promise<ApplyResult> {
    const report = await runDocGraphCommand(ctx.db, {
      mode: 'apply', signal: ctx.signal, onProject: (done, total) => sink.progress(done, total),
    }, where(ctx)) as Record<string, any>;
    sink.log(`inserted ${report.edgesInserted} edge(s) over ${report.entriesScanned} entr(y/ies)`);
    return { changes: Number(report.edgesInserted ?? 0), cancelled: ctx.signal.aborted, report };
  }

  /** Verify: a full read-only scan finds no missing edge. */
  async verify(ctx: ExecContext): Promise<VerifyResult> {
    const report = await runDocGraphCommand(ctx.db, { mode: 'plan' }, where(ctx)) as Record<string, any>;
    const ok = Number(report.edgesNew ?? 0) === 0;
    return { ok, status: ok ? 'applied' : 'partially-applied', report };
  }

  /** Cheap counts: edges and live entries. */
  private async counts(ctx: ExecContext): Promise<{ edges: number; entries: number }> {
    if (!(await tableExists(ctx.db, 'knowledge_graph_edges'))) return { edges: 0, entries: 0 };
    const row = await ctx.db.getAsync<{ cnt: number | string }>('SELECT COUNT(*) AS cnt FROM knowledge_entries WHERE archived = 0');
    return { edges: await countEdges(ctx.db), entries: Number(row?.cnt ?? 0) };
  }

  /** Fingerprint of the cheap counts. */
  async stateFingerprint(ctx: ExecContext): Promise<string> {
    return fingerprintOf(await this.counts(ctx));
  }

  /** List status (best effort): no edges for existing entries = not applied. */
  async status(ctx: ExecContext): Promise<MigrationStatus> {
    const c = await this.counts(ctx);
    return c.entries > 0 && c.edges === 0 ? 'not-applied' : 'applied';
  }
}
