/**
 * rollback-vectors.mjs — the DDL rollback of the KB vector store v2.
 *
 * SA4E-467 (TDD §4.8.4). The rollback drops the ANN column and its data and
 * the provenance columns; the LEGACY bytea columns are NEVER dropped, so the
 * pre-migration state is fully restorable by re-running the migration.
 *
 * `idx_kv_entry_uidx` is intentionally NOT dropped — the ON CONFLICT upsert
 * depends on it (D-2).
 */
import { envInt } from '../../src/modules/memory/vector/cli-contract.ts';
import {
  connect,
  preflight,
  printHeader,
  refuse,
  releaseAdvisoryLock,
  resolveScriptMode,
  takeAdvisoryLock,
  writeEvidence,
} from './kb-vector-lib.mjs';

const argv = process.argv.slice(2);
const env = process.env;
const LIMIT = envInt(env, 'KB_VECTOR_LIMIT', 0);

/**
 * The exact statements of the rollback (TDD §4.8.4).
 *
 * The DDL list is the TDD block VERBATIM (the legacy bytea columns are never
 * dropped, `idx_kv_entry_uidx` is intentionally kept).
 *
 * The first statement restores the ROW COUNT: before the migration
 * `knowledge_vectors` held **0 rows** — every row in it was written by this
 * ticket's migration. The D-2 drill criterion (TDD §4.8.4) is "`knowledge_vectors`
 * is back to 0 rows", and §4.8.2.1 explicitly allows `rollback-vectors.mjs`
 * to be the only script of this ticket that issues a `DELETE`/`TRUNCATE`/`DROP`.
 * Leaving the migrated rows behind would produce a half-migrated table (rows
 * without the provenance columns) — a worse state than the pre-migration one.
 *
 * NOTE (a TDD internal tension, reported to the SM): the §4.8.4 SQL block lists
 * only the DDL statements, while its own D-2 pass criterion requires the 0-row
 * state. The row cleanup below is the resolution; it is a guarded, explicit,
 * operator-initiated action (3 conditions + a verified backup).
 */
export const ROLLBACK_STATEMENTS = [
  'DELETE FROM knowledge_vectors',
  'DROP INDEX IF EXISTS idx_kv_embedding_hnsw',
  'DROP INDEX IF EXISTS idx_kv_embedding_ivfflat',
  'DROP INDEX IF EXISTS idx_kv_needs_reindex',
  'DROP INDEX IF EXISTS idx_kv_model',
  'ALTER TABLE knowledge_vectors DROP COLUMN IF EXISTS embedding',
  'ALTER TABLE knowledge_vectors DROP COLUMN IF EXISTS content_hash',
  'ALTER TABLE knowledge_vectors DROP COLUMN IF EXISTS source',
  'ALTER TABLE knowledge_vectors DROP COLUMN IF EXISTS backend_kind',
  'ALTER TABLE knowledge_vectors DROP COLUMN IF EXISTS needs_reindex',
  'ALTER TABLE knowledge_vectors DROP COLUMN IF EXISTS provenance_source',
  'ALTER TABLE knowledge_vectors DROP COLUMN IF EXISTS provenance_confidence',
  'ALTER TABLE knowledge_vectors DROP COLUMN IF EXISTS embedded_at',
];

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
      const { RefusalError } = await import('./kb-vector-lib.mjs');
      throw new RefusalError('KB_VECTOR_MIGRATION_ALREADY_RUNNING',
        'another kb-vector run holds the advisory lock');
    }
  }

  const before = await snapshot(conn);
  const report = {
    mode: mode === 'APPLY' ? 'apply' : 'plan',
    statements: ROLLBACK_STATEMENTS,
    executed: [],
    before,
    after: null,
    durationMs: 0,
    measuredAt: new Date().toISOString(),
    engine,
  };

  if (mode === 'APPLY') {
    await conn.client.query('BEGIN');
    try {
      for (const sql of ROLLBACK_STATEMENTS) {
        await conn.client.query(sql);
        report.executed.push(sql);
      }
      await conn.client.query('COMMIT');
    } catch (err) {
      await conn.client.query('ROLLBACK');
      throw err;
    }
    report.after = await snapshot(conn);
  }

  report.durationMs = Date.now() - started;
  console.log(JSON.stringify(report, null, 2));
  writeEvidence(`kb-vector-rollback-${mode.toLowerCase()}.report.json`, `${JSON.stringify(report, null, 2)}\n`);
} catch (err) {
  refuse(err);
} finally {
  if (conn) {
    try { if (lockTaken) await releaseAdvisoryLock(conn.client); } catch { /* ignore */ }
    await conn.client.end().catch(() => undefined);
  }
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
