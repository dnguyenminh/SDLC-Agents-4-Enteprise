/**
 * kb-chunk-db.mjs — the connection + the pre-flight of `kb:chunk:migrate:*`.
 *
 * SA4E-460 / C2 (TDD §3.6). It owns:
 *   - the connection resolution (env first, then the repo credential store)
 *   - the pre-flight guards (SA4E-479: moved to src/.../console/executors/chunk/chunk-preflight.ts
 *     and re-exported here, so the CLI and the admin console share one implementation)
 *
 * NEVER a hardcoded host / port / password.
 */
import { Client } from 'pg';
import { readUatConnection } from '../../db/uat-db-lib.mjs';
import { targetDatabase } from '../../../src/modules/memory/migrations/chunk/cli-contract.ts';
import { RefusalError } from './kb-chunk-errors.mjs';
export { preflightChunk } from '../../../src/modules/memory/migrations/console/executors/chunk/chunk-preflight.ts';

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
