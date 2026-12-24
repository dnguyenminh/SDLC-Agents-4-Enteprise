/**
 * rollback-vectors.mjs — the DDL rollback of the KB vector store v2.
 *
 * SA4E-467 (TDD §4.8.4, review B1). The rollback drops the ANN column and
 * the provenance columns; the LEGACY bytea columns are NEVER dropped, so the
 * pre-migration state is fully restorable by re-running the migration.
 *
 * **The DELETE is SCOPED** (B1): it only removes the rows this ticket wrote
 * (`provenance_source IN (legacy_bytea_converted, legacy_bytea_hash_space,
 * onnx_reembed, benchmark_seed)`). The live rows written by
 * `persistLiveEmbedding` (`live_onnx`) CANNOT be restored by a re-migration
 * (their task is already `COMPLETED`) ⇒ they are PRESERVED. When such rows
 * exist the rollback REFUSES (exit ≠ 0, zero write) unless the operator sets
 * `KB_VECTOR_ROLLBACK_PRESERVE_LIVE=1` (then only the ticket rows go).
 *
 * `idx_kv_entry_uidx` is intentionally NOT dropped — the ON CONFLICT upsert
 * depends on it (D-2).
 */
import {
  connect,
  preflight,
  printHeader,
  refuse,
  RefusalError,
  releaseAdvisoryLock,
  resolveScriptMode,
  takeAdvisoryLock,
  writeEvidence,
} from './kb-vector-lib.mjs';
import {
  ROLLBACK_STATEMENTS,
  TICKET_PROVENANCE_SOURCES,
  countLiveRows,
  countRowsBySource,
  deleteTicketRows,
  sourceDelta,
} from './lib/rollback/rollback-scope.mjs';

const argv = process.argv.slice(2);
const env = process.env;
const PRESERVE_LIVE = (env.KB_VECTOR_ROLLBACK_PRESERVE_LIVE ?? '') === '1';

let mode = 'PLAN';
let refusal = null;
try {
  mode = resolveScriptMode(argv, env).mode;
} catch (err) {
  refusal = err;
}
printHeader(argv, env, mode);
if (refusal) refuse(refusal);

const started = Date.now();
let conn = null;
let lockTaken = false;
try {
  conn = await connect(env);
  const engine = await preflight(conn, env, { requireWrite: mode === 'APPLY' });
  if (mode === 'APPLY') {
    lockTaken = await takeAdvisoryLock(conn.client);
    if (!lockTaken) {
      throw new RefusalError('KB_VECTOR_MIGRATION_ALREADY_RUNNING',
        'another kb-vector run holds the advisory lock');
    }
  }

  const before = await snapshot(conn);
  const rowsBySourceBefore = await countRowsBySource(conn);
  const liveRowsBefore = await countLiveRows(conn);
  const report = {
    mode: mode === 'APPLY' ? 'apply' : 'plan',
    statements: ROLLBACK_STATEMENTS,
    executed: [],
    before,
    after: null,
    rowsBySourceBefore,
    deletedBySource: {},
    preservedLiveRows: liveRowsBefore,
    refusedBecauseLiveRows: false,
    preserveLive: PRESERVE_LIVE,
    ticketProvenanceSources: TICKET_PROVENANCE_SOURCES,
    durationMs: 0,
    measuredAt: new Date().toISOString(),
    engine,
  };

  if (mode === 'APPLY') {
    // B1 — the safety gate: live rows (not owned by this ticket) must survive.
    if (liveRowsBefore > 0 && !PRESERVE_LIVE) {
      report.refusedBecauseLiveRows = true;
      report.durationMs = Date.now() - started;
      writeReport(report);
      throw new RefusalError('KB_VECTOR_ROLLBACK_LIVE_ROWS_PRESENT',
        `knowledge_vectors holds ${liveRowsBefore} row(s) that SA4E-467 does not own `
        + `(provenance_source outside ${TICKET_PROVENANCE_SOURCES.join(', ')}) — the rollback `
        + 'refuses to delete them; set KB_VECTOR_ROLLBACK_PRESERVE_LIVE=1 to keep them and '
        + 'roll back the ticket rows only',
        { preservedLiveRows: liveRowsBefore });
    }
    await conn.client.query('BEGIN');
    try {
      const deleted = await deleteTicketRows(conn);
      report.executed.push(ROLLBACK_STATEMENTS[0]);
      report.deletedRows = deleted;
      // The proof is measured INSIDE the transaction, before the provenance
      // columns are dropped (they are needed to identify the live rows).
      const rowsBySourceAfterDelete = await countRowsBySource(conn);
      report.deletedBySource = sourceDelta(rowsBySourceBefore, rowsBySourceAfterDelete);
      report.preservedLiveRows = await countLiveRows(conn);
      await conn.client.query('COMMIT');
    } catch (err) {
      await conn.client.query('ROLLBACK');
      throw err;
    }
    // DDL runs AFTER the DML transaction (autocommit): a failing DDL statement
    // must not poison the delete transaction, and the delete stays committed.
    for (const sql of ROLLBACK_STATEMENTS.slice(1)) {
      await conn.client.query(sql);
      report.executed.push(sql);
    }
    report.after = await snapshot(conn);
  }

  report.durationMs = Date.now() - started;
  console.log(JSON.stringify(report, null, 2));
  writeReport(report);
} catch (err) {
  refuse(err);
} finally {
  if (conn) {
    try { if (lockTaken) await releaseAdvisoryLock(conn.client); } catch (e) { console.error('[cleanup] releaseAdvisoryLock failed: ' + (e?.message ?? e)); }
    await conn.client.end().catch((e) => console.error('[cleanup] ' + (e?.message ?? e)));
  }
}

/** Write the rollback artefact (also used for the refusal — the evidence). */
function writeReport(report) {
  writeEvidence(`kb-vector-rollback-${report.mode}.report.json`,
    `${JSON.stringify(report, null, 2)}\n`);
}

/** The observable state of the vector store (the rollback drill evidence). */
async function snapshot(conn) {
  const columns = await conn.client.query(
    `SELECT column_name FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'knowledge_vectors'
      ORDER BY column_name`);
  const indexes = await conn.client.query(
    `SELECT indexname FROM pg_indexes
      WHERE schemaname = 'public' AND tablename = 'knowledge_vectors'
      ORDER BY indexname`);
  let rows = 0;
  try {
    const res = await conn.client.query('SELECT COUNT(*)::int AS c FROM knowledge_vectors');
    rows = res.rows[0].c;
  } catch { rows = null; }
  return {
    columns: columns.rows.map((r) => r.column_name),
    indexes: indexes.rows.map((r) => r.indexname),
    rows,
  };
}
