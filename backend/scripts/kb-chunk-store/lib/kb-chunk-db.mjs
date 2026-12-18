/**
 * kb-chunk-db.mjs — the connection + the pre-flight of `kb:chunk:migrate:*`.
 *
 * SA4E-460 / C2 (TDD §3.6). It owns:
 *   - the connection resolution (env first, then the repo credential store)
 *   - the pre-flight guards — every refusal is a single machine-readable code,
 *     a non-zero exit and ZERO writes
 *
 * NEVER a hardcoded host / port / password.
 */
import { Client } from 'pg';
import { readUatConnection } from '../../db/uat-db-lib.mjs';
import {
  checkTargetDatabase, checkWriteGuards, targetDatabase,
} from '../../../src/modules/memory/migrations/chunk/cli-contract.ts';
import { RefusalError } from './kb-chunk-errors.mjs';

/**
 * Resolve the connection.
 *
 * Channel 1 — `DATABASE_URL`.
 * Channel 2 — the standard `PG*` environment variables.
 * Channel 3 — the repo credential store (`backend/.code-intel/database.json`).
 */
export function resolveChunkConnection(env = process.env) {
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
export async function connectChunkDatabase(env = process.env) {
  const resolved = resolveChunkConnection(env);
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
    throw new RefusalError(
      'KB_CHUNK_NO_DATABASE',
      `cannot connect to the target database: ${err?.message ?? err}`,
      { source: resolved.source },
    );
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
 * The pre-flight (TDD §3.6).
 *
 * The target guard runs in EVERY mode; the write + backup guards run in
 * APPLY only. A refusal never reaches a DDL statement.
 */
export async function preflightChunk(conn, env, { requireWrite }) {
  const dbGuard = checkTargetDatabase(env, conn.measuredDatabase);
  if (!dbGuard.ok) {
    throw new RefusalError(dbGuard.code, dbGuard.reason, { measuredDatabase: conn.measuredDatabase });
  }
  if (requireWrite) {
    const writeGuard = checkWriteGuards(env);
    if (!writeGuard.ok) {
      throw new RefusalError(writeGuard.code, writeGuard.reason, { target: targetDatabase(env) });
    }
  }
  return {
    database: conn.measuredDatabase,
    pgVersion: conn.pgVersion,
    target: targetDatabase(env),
    source: conn.source,
  };
}
