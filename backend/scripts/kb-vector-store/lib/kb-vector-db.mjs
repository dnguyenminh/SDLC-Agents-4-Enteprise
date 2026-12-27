/**
 * kb-vector-db.mjs — the connection + the pre-flight of the `kb:vector:*` scripts.
 *
 * SA4E-467 (TDD §4.8.2.1 P-1 … P-8). It owns the connection resolution (env first,
 * then the repo credential store). SA4E-479: the pre-flight checks and the advisory
 * lock (P-7) live in src/.../console/executors/vector/vector-preflight.ts and are
 * re-exported here, so the CLI and the admin console share one implementation.
 *
 * NEVER a hardcoded host / port / password.
 */
import { Client } from 'pg';
import { readUatConnection } from '../../db/uat-db-lib.mjs';
import { targetDatabase } from '../../../src/modules/memory/vector/cli-contract.ts';
import * as shared from '../../../src/modules/memory/migrations/console/executors/vector/vector-preflight.ts';
import { RefusalError } from './kb-vector-errors.mjs';

export const { MIN_PG_MAJOR, MIN_PGVECTOR, ADVISORY_LOCK_KEY, preflight, takeAdvisoryLock, releaseAdvisoryLock } = shared;

/** `KB_VECTOR_MIN_PG_MAJOR` may only LOWER the gate (default env = process.env). */
export function resolveMinPgMajor(env = process.env) {
  return shared.resolveMinPgMajor(env);
}

/** `KB_VECTOR_MIN_PGVECTOR` may only LOWER the gate (default env = process.env). */
export function resolveMinPgvector(env = process.env) {
  return shared.resolveMinPgvector(env);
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
