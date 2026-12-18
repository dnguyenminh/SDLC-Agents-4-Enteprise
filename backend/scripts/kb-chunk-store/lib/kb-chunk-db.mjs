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
import { checkPrerequisites } from '../../../src/modules/memory/migrations/chunk/cli-prerequisites.ts';
import { hasVectorExtension, readPendingTaskColumns } from './kb-chunk-schema.mjs';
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
  return resolveEnvConnection(env, database) ?? resolveStoredConnection(database);
}

/** Channel 1 + channel 2 — `null` when the environment carries no endpoint. */
function resolveEnvConnection(env, database) {
  if (env.DATABASE_URL) {
    return { connectionString: env.DATABASE_URL, database, source: 'DATABASE_URL' };
  }
  if (!env.PGHOST || !env.PGUSER) return null;
  return {
    host: env.PGHOST, port: Number(env.PGPORT || 5432), user: env.PGUSER,
    password: env.PGPASSWORD ?? '', database: env.PGDATABASE || database, source: 'PG*',
  };
}

/** Channel 3 — the repo credential store. */
function resolveStoredConnection(database) {
  const stored = readUatConnection();
  return {
    host: stored.host, port: stored.port, user: stored.username,
    password: stored.password, database, source: 'database.json',
  };
}

/** Build the pg client of the resolved connection. */
function createChunkClient(resolved) {
  if (resolved.connectionString) return new Client({ connectionString: resolved.connectionString });
  return new Client({
    host: resolved.host, port: resolved.port, user: resolved.user,
    password: resolved.password, database: resolved.database,
  });
}

/** Connect — an unreachable endpoint is a refusal, never a partial run. */
async function connectChunkClient(client, source) {
  try {
    await client.connect();
  } catch (err) {
    throw new RefusalError(
      'KB_CHUNK_NO_DATABASE',
      `cannot connect to the target database: ${err?.message ?? err}`,
      { source },
    );
  }
}

/** Connect and re-read `current_database()` — the guard never trusts the name. */
export async function connectChunkDatabase(env = process.env) {
  const resolved = resolveChunkConnection(env);
  const client = createChunkClient(resolved);
  await connectChunkClient(client, resolved.source);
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
 * The target guard runs in EVERY mode; the prerequisite guard (migration 009
 * + pgvector) runs in EVERY mode; the write + backup guards run in APPLY
 * only. A refusal never reaches a DDL statement.
 */
export async function preflightChunk(conn, env, { requireWrite }) {
  assertTargetGuard(env, conn.measuredDatabase);
  await assertPrerequisiteGuard(conn.client);
  if (requireWrite) assertWriteGuard(env);
  return {
    database: conn.measuredDatabase,
    pgVersion: conn.pgVersion,
    target: targetDatabase(env),
    source: conn.source,
  };
}

/**
 * The prerequisite guard — the controlled 009 and pgvector must be present.
 *
 * The probes are READ ONLY; a failing probe is a refusal too (the CLI never
 * guesses the state of the database).
 */
async function assertPrerequisiteGuard(client) {
  let guard;
  try {
    const [columns, vectorExtension] = await Promise.all([
      readPendingTaskColumns(client),
      hasVectorExtension(client),
    ]);
    guard = checkPrerequisites(columns, vectorExtension);
  } catch (err) {
    throw new RefusalError(
      'KB_CHUNK_PREREQUISITE_MISSING',
      `cannot verify the prerequisites of migration 010: ${err?.message ?? err}`,
    );
  }
  if (guard.ok) return;
  throw new RefusalError(guard.code, guard.reason);
}

/** The target-database guard — refuses before any statement. */
function assertTargetGuard(env, measuredDatabase) {
  const guard = checkTargetDatabase(env, measuredDatabase);
  if (guard.ok) return;
  throw new RefusalError(guard.code, guard.reason, { measuredDatabase });
}

/** The write + backup guards — they authorise APPLY only. */
function assertWriteGuard(env) {
  const guard = checkWriteGuards(env);
  if (guard.ok) return;
  throw new RefusalError(guard.code, guard.reason, { target: targetDatabase(env) });
}
