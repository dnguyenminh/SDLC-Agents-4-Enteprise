/**
 * kb-vector-db.mjs — the connection + the pre-flight of the `kb:vector:*` scripts.
 *
 * SA4E-467 (TDD §4.8.2.1 P-1 … P-8). It owns:
 *   - the connection resolution (env first, then the repo credential store)
 *   - the pre-flight checks — every abort is a non-zero exit, a single reason
 *     line and ZERO writes
 *   - the advisory lock (P-7)
 *
 * NEVER a hardcoded host / port / password.
 */
import { Client } from 'pg';
import { readUatConnection } from '../../db/uat-db-lib.mjs';
import {
  checkTargetDatabase,
  checkWriteGuards,
  targetDatabase,
} from '../../../src/modules/memory/vector/cli-contract.ts';
import { RefusalError, compareSemver } from './kb-vector-errors.mjs';

/** The minimum PostgreSQL major version (TDD §4.3). */
export const MIN_PG_MAJOR = 12;
/** The minimum pgvector version (TDD §4.3). */
export const MIN_PGVECTOR = '0.5.0';
/** The advisory-lock key of the migration (TDD §4.8.2.1 P-7). */
export const ADVISORY_LOCK_KEY = 'sa4e_kb_vector_migration';

/**
 * The effective minimum PostgreSQL major version.
 *
 * `KB_VECTOR_MIN_PG_MAJOR` may only LOWER the gate (an operator running an
 * older instance for a drill) — it can never raise it above the TDD minimum.
 */
export function resolveMinPgMajor(env = process.env) {
  const raw = Number.parseInt((env.KB_VECTOR_MIN_PG_MAJOR ?? '').trim(), 10);
  if (!Number.isFinite(raw) || raw <= 0) return MIN_PG_MAJOR;
  return Math.min(raw, MIN_PG_MAJOR);
}

/**
 * The effective minimum pgvector version.
 *
 * `KB_VECTOR_MIN_PGVECTOR` may only LOWER the gate — it can never raise it
 * above the TDD minimum.
 */
export function resolveMinPgvector(env = process.env) {
  const raw = (env.KB_VECTOR_MIN_PGVECTOR ?? '').trim();
  if (!raw) return MIN_PGVECTOR;
  return compareSemver(raw, MIN_PGVECTOR) < 0 ? raw : MIN_PGVECTOR;
}

/**
 * Resolve the connection.
 *
 * Channel 1 — `DATABASE_URL` (the endpoint comes from the environment).
 * Channel 2 — the standard `PG*` environment variables.
 * Channel 3 — the repo credential store (`backend/.code-intel/database.json`).
 */
export function resolveConnection(env = process.env) {
  const database = targetDatabase(env);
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

/** Connect and re-read `current_database()` — the guard never trusts the name. */
export async function connect(env = process.env) {
  const resolved = resolveConnection(env);
  const client = resolved.connectionString
    ? new Client({ connectionString: resolved.connectionString })
    : new Client({
      host: resolved.host,
      port: resolved.port,
      user: resolved.user,
      password: resolved.password,
      database: resolved.database,
    });
  try {
    await client.connect();
  } catch (err) {
    throw new RefusalError('KB_VECTOR_NO_DATABASE_URL',
      `cannot connect to the target database: ${err?.message ?? err}`,
      { source: resolved.source });
  }
  const row = await client.query('SELECT current_database() AS db, version() AS version');
  return {
    client,
    measuredDatabase: row.rows[0].db,
    pgVersion: row.rows[0].version,
    source: resolved.source,
  };
}

/**
 * The pre-flight (TDD §4.8.2.1 P-1 … P-8).
 *
 * Runs BEFORE any DDL / DML. In APPLY mode it also checks the three
 * simultaneous conditions (target allow-list · write guard · backup guard).
 */
export async function preflight(conn, env, { requireWrite }) {
  const target = targetDatabase(env);
  const dbGuard = checkTargetDatabase(env, conn.measuredDatabase);
  if (!dbGuard.ok) throw new RefusalError(dbGuard.code, dbGuard.reason, { measuredDatabase: conn.measuredDatabase });
  if (requireWrite) {
    const writeGuard = checkWriteGuards(env);
    if (!writeGuard.ok) throw new RefusalError(writeGuard.code, writeGuard.reason, { target });
  }
  const pgMajor = Number(/PostgreSQL\s+(\d+)/i.exec(conn.pgVersion)?.[1] ?? 0);
  const minPgMajor = resolveMinPgMajor(env);
  if (pgMajor < minPgMajor) {
    throw new RefusalError('KB_VECTOR_UNSUPPORTED_PG_VERSION',
      `PostgreSQL ${minPgMajor}+ is required (measured ${conn.pgVersion})`, { pgMajor });
  }
  const ext = await conn.client.query(
    "SELECT extversion FROM pg_extension WHERE extname = 'vector'",
  );
  const pgvectorVersion = ext.rows[0]?.extversion ?? '';
  if (!pgvectorVersion) {
    throw new RefusalError('KB_VECTOR_NO_PGVECTOR',
      'the pgvector extension is missing — install it before running this script', { database: conn.measuredDatabase });
  }
  const minPgvector = resolveMinPgvector(env);
  if (compareSemver(pgvectorVersion, minPgvector) < 0) {
    throw new RefusalError('KB_VECTOR_PGVECTOR_TOO_OLD',
      `pgvector ${minPgvector}+ is required (measured ${pgvectorVersion})`, { pgvectorVersion });
  }
  return {
    pgVersion: conn.pgVersion,
    pgMajor,
    pgvectorVersion,
    minPgMajor,
    minPgvector,
    database: conn.measuredDatabase,
    host: conn.source,
    endpoint: `${conn.source}:${conn.measuredDatabase}`,
    target: conn.measuredDatabase === 'sa4e_db' ? 'prod' : 'uat',
  };
}

/** Take the advisory lock (P-7) — false ⇒ another run holds it. */
export async function takeAdvisoryLock(client) {
  const res = await client.query(
    "SELECT pg_try_advisory_lock(hashtext($1)) AS locked",
    [ADVISORY_LOCK_KEY],
  );
  return Boolean(res.rows[0]?.locked);
}

/** Release the advisory lock. */
export async function releaseAdvisoryLock(client) {
  await client.query('SELECT pg_advisory_unlock(hashtext($1))', [ADVISORY_LOCK_KEY]);
}
