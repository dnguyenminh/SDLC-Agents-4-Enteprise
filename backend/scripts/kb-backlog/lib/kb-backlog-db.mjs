/**
 * kb-backlog-db.mjs — the connection + the pre-flight of the `kb:backlog:*` scripts.
 *
 * SA4E-468 (TDD §8.3). It owns:
 *   - the connection resolution (env first, then the repo credential store)
 *   - the pre-flight checks — every abort is a non-zero exit, a single reason
 *     line and ZERO writes
 *   - the target guard — `current_database()` is re-read RIGHT BEFORE a write
 *
 * NEVER a hardcoded host / port / password.
 */
import { readUatConnection } from '../../db/uat-db-lib.mjs';
import { PostgresAdapter } from '../../../src/database/adapters/PostgresAdapter.ts';
import {
  BACKLOG_ERROR_CODES,
  backlogTargetDatabase,
  checkBacklogTargetDatabase,
  checkBacklogWriteGuards,
} from '../../../src/modules/memory/task-queue/backlog-cli-contract.ts';
import { RefusalError } from './kb-backlog-errors.mjs';

/**
 * Resolve the connection.
 *
 * Channel 1 — `DATABASE_URL`.
 * Channel 2 — the standard `PG*` environment variables.
 * Channel 3 — the repo credential store (`backend/.code-intel/database.json`).
 */
export function resolveConnection(env = process.env) {
  const database = backlogTargetDatabase(env);
  if (env.DATABASE_URL) {
    return { connectionString: env.DATABASE_URL, database, source: 'DATABASE_URL' };
  }
  if (env.PGHOST && env.PGUSER) {
    return {
      host: env.PGHOST,
      port: Number(env.PGPORT || 5432),
      user: env.PGUSER,
      password: env.PGPASSWORD ?? '',
      database: env.PGDATABASE || database,
      source: 'PG*',
    };
  }
  const stored = readUatConnection();
  return {
    host: stored.host,
    port: stored.port,
    user: stored.username,
    password: stored.password,
    database,
    source: 'database.json',
  };
}

/** Connect and MEASURE `current_database()` — the guard never trusts the name. */
export async function connect(env = process.env) {
  const resolved = resolveConnection(env);
  let adapter;
  if (resolved.connectionString) {
    const url = new URL(resolved.connectionString);
    adapter = new PostgresAdapter({
      host: url.hostname,
      port: Number(url.port || 5432),
      username: decodeURIComponent(url.username),
      password: decodeURIComponent(url.password),
      database: url.pathname.replace(/^\//, '') || resolved.database,
      ssl: false,
    });
  } else {
    adapter = new PostgresAdapter({
      host: resolved.host,
      port: resolved.port,
      username: resolved.user,
      password: resolved.password,
      database: resolved.database,
      ssl: false,
    });
  }
  try {
    await adapter.connect();
  } catch (err) {
    throw new RefusalError('KB_BACKLOG_NO_CONNECTION',
      `cannot connect to the target database: ${err?.message ?? err}`,
      { source: resolved.source });
  }
  const dbRow = await adapter.getAsync('SELECT current_database() AS db, version() AS version');
  return {
    adapter,
    measuredDatabase: dbRow?.db ?? '',
    pgVersion: dbRow?.version ?? '',
    source: resolved.source,
  };
}

/**
 * The pre-flight (TDD §8.3).
 *
 * In APPLY mode it checks the THREE simultaneous conditions:
 *   1. the target database allow-list (UAT by default, prod only with the flag);
 *   2. the write guard (`KB_BACKLOG_ALLOW_WRITE=1`);
 *   3. the backup guard (`KB_BACKLOG_BACKUP_VERIFIED=1`).
 *
 * It also checks that the 009 migration has landed — the backoff gate
 * (`next_attempt_at`) and the error class (`error_class`) MUST exist before a
 * mutation, otherwise the drain would silently run WITHOUT the backoff.
 */
export async function preflight(conn, env, { requireWrite }) {
  const target = backlogTargetDatabase(env);
  const dbGuard = checkBacklogTargetDatabase(env, conn.measuredDatabase);
  if (!dbGuard.ok) {
    throw new RefusalError(dbGuard.code, dbGuard.reason, { measuredDatabase: conn.measuredDatabase });
  }
  if (requireWrite) {
    const writeGuard = checkBacklogWriteGuards(env);
    if (!writeGuard.ok) throw new RefusalError(writeGuard.code, writeGuard.reason, { target });
    const missing = await missingBacklogColumns(conn.adapter);
    if (missing.length > 0) {
      throw new RefusalError(BACKLOG_ERROR_CODES.MIGRATION_MISSING,
        `pending_tasks is missing the backlog columns (${missing.join(', ')}) — apply the 009-pending-task-backlog migration first`,
        { missing });
    }
  }
  return {
    database: conn.measuredDatabase,
    pgVersion: conn.pgVersion,
    endpoint: `${conn.source}:${conn.measuredDatabase}`,
    target: conn.measuredDatabase === 'sa4e_db' ? 'prod' : 'uat',
  };
}

/** The backlog columns the mutation paths need (migration 009 + the marker). */
const REQUIRED_BACKLOG_COLUMNS = ['content_hash', 'next_attempt_at', 'error_class', 'dead_lettered_at'];

/** The backlog columns that are missing from the live schema. */
async function missingBacklogColumns(adapter) {
  const res = await adapter.allAsync(
    `SELECT column_name AS name FROM information_schema.columns
      WHERE table_schema = current_schema() AND table_name = 'pending_tasks'`,
  );
  const present = new Set(res.map((row) => row.name));
  return REQUIRED_BACKLOG_COLUMNS.filter((column) => !present.has(column));
}

/**
 * Re-read `current_database()` RIGHT BEFORE a write (the SM data-safety rule).
 *
 * The guard never trusts the name in the connection string — the measured
 * value is the only authority. A mismatch aborts with ZERO writes.
 */
export async function assertTargetBeforeWrite(adapter, env) {
  const row = await adapter.getAsync('SELECT current_database() AS db');
  const measured = row?.db ?? '';
  const guard = checkBacklogTargetDatabase(env, measured);
  if (!guard.ok) {
    throw new RefusalError(guard.code, guard.reason, { measuredDatabase: measured });
  }
  return measured;
}
