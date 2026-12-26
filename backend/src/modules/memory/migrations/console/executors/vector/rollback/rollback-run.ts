/**
 * SA4E-467 / SA4E-479 — the body of `kb:vector:rollback` (moved out of the module-level code of
 * rollback-vectors.mjs). B1 safety gate: live rows (not owned by SA4E-467) must survive, so
 * the apply refuses unless KB_VECTOR_ROLLBACK_PRESERVE_LIVE=1. DML in one transaction,
 * DDL AFTER it in autocommit (a failing DDL never poisons the committed delete).
 */
import type { ExecEnv } from '../../../models/ExecutorContract.js';
import type { ClientConn } from '../migrate/migrate-plan.js';
import { RefusalError } from '../vector-errors.js';
import {
  countLiveRows, countRowsBySource, deleteTicketRows, ROLLBACK_STATEMENTS, sourceDelta, TICKET_PROVENANCE_SOURCES,
} from './rollback-scope.js';

/** Input of one rollback run. */
export interface RollbackRunInput {
  readonly apply: boolean;
  readonly engine: unknown;
  readonly env: ExecEnv;
  /** Called with the report before the live-rows refusal is thrown (the CLI writes evidence). */
  readonly onRefusal?: (report: Record<string, any>) => void;
}

/** The observable state of the vector store (public schema, the drill evidence). */
export async function snapshotVectorStore(conn: ClientConn) {
  const columns = await conn.client.query(
    `SELECT column_name FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'knowledge_vectors' ORDER BY column_name`);
  const indexes = await conn.client.query(
    `SELECT indexname FROM pg_indexes
      WHERE schemaname = 'public' AND tablename = 'knowledge_vectors' ORDER BY indexname`);
  let rows: number | null = 0;
  try {
    rows = (await conn.client.query('SELECT COUNT(*)::int AS c FROM knowledge_vectors')).rows[0].c;
  } catch { rows = null; } // table absent: reported as null rows (evidence, not a failure)
  return { columns: columns.rows.map((r) => r.column_name), indexes: indexes.rows.map((r) => r.indexname), rows };
}

/** The report before any write. */
async function baseReport(conn: ClientConn, input: RollbackRunInput, preserveLive: boolean) {
  const rowsBySourceBefore = await countRowsBySource(conn);
  return {
    mode: input.apply ? 'apply' : 'plan', statements: ROLLBACK_STATEMENTS, executed: [] as string[],
    before: await snapshotVectorStore(conn), after: null as unknown, rowsBySourceBefore, deletedBySource: {},
    preservedLiveRows: await countLiveRows(conn), refusedBecauseLiveRows: false, preserveLive,
    ticketProvenanceSources: TICKET_PROVENANCE_SOURCES, durationMs: 0, measuredAt: new Date().toISOString(),
    engine: input.engine,
  } as Record<string, any>;
}

/** The scoped DELETE in one transaction; the proof is measured before the columns are dropped. */
async function deleteLeg(conn: ClientConn, report: Record<string, any>): Promise<void> {
  await conn.client.query('BEGIN');
  try {
    report.deletedRows = await deleteTicketRows(conn);
    report.executed.push(ROLLBACK_STATEMENTS[0]);
    report.deletedBySource = sourceDelta(report.rowsBySourceBefore, await countRowsBySource(conn));
    report.preservedLiveRows = await countLiveRows(conn);
    await conn.client.query('COMMIT');
  } catch (err) {
    await conn.client.query('ROLLBACK');
    throw err;
  }
}

/** B1 refusal when live rows exist and PRESERVE_LIVE is not set. */
function refuseLiveRows(report: Record<string, any>, input: RollbackRunInput, started: number): never {
  report.refusedBecauseLiveRows = true;
  report.durationMs = Date.now() - started;
  input.onRefusal?.(report);
  throw new RefusalError('KB_VECTOR_ROLLBACK_LIVE_ROWS_PRESENT',
    `knowledge_vectors holds ${report.preservedLiveRows} row(s) that SA4E-467 does not own `
    + `(provenance_source outside ${TICKET_PROVENANCE_SOURCES.join(', ')}) — the rollback `
    + 'refuses to delete them; set KB_VECTOR_ROLLBACK_PRESERVE_LIVE=1 to keep them and '
    + 'roll back the ticket rows only', { preservedLiveRows: report.preservedLiveRows });
}

/** Run the rollback body; PLAN never writes. */
export async function runVectorRollback(conn: ClientConn, input: RollbackRunInput): Promise<Record<string, any>> {
  const started = Date.now();
  const preserveLive = (input.env.KB_VECTOR_ROLLBACK_PRESERVE_LIVE ?? '') === '1';
  const report = await baseReport(conn, input, preserveLive);
  if (input.apply) {
    if (report.preservedLiveRows > 0 && !preserveLive) refuseLiveRows(report, input, started);
    await deleteLeg(conn, report);
    for (const sql of ROLLBACK_STATEMENTS.slice(1)) {
      await conn.client.query(sql);
      report.executed.push(sql);
    }
    report.after = await snapshotVectorStore(conn);
  }
  report.durationMs = Date.now() - started;
  return report;
}
