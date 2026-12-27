/**
 * The PostgreSQL fixture of the SA4E-467 integration suites.
 *
 * The suite runs against a REAL PostgreSQL with pgvector:
 *   - primary   — the UAT database `sa4e_db_uat` (the prod server ⇒ parity)
 *   - fallback  — `TEST_PG_URL` / `DATABASE_URL` / the standard `PG*` vars
 *   - local dev — the repo credential store (`backend/.code-intel/database.json`)
 *
 * ISOLATION: every suite runs inside its OWN PostgreSQL schema
 * (`sa4e_467_it_<pid>_<rand>`) and drops it in the teardown — the production
 * tables are never touched. The schema name is derived from a fixed prefix,
 * so the DROP can never hit another schema.
 */

import { Client } from 'pg';
import type { DatabaseAdapter } from '../../../../database/adapters/DatabaseAdapter.js';
import { translatePlaceholders } from '../../../../database/adapters/pg-sql-utils.js';
import { createTables } from './pg-fixture-schema.js';

/** The schema prefix of the fixture — ONLY schemas with this prefix are dropped. */
export const FIXTURE_SCHEMA_PREFIX = 'sa4e_467_it_';

/** The connection parameters of the target PostgreSQL. */
export interface PgTarget {
  connectionString?: string;
  host?: string;
  port?: number;
  user?: string;
  password?: string;
  database?: string;
}

/** The fixture — a real client + a real adapter over one connection. */
export interface PgFixture {
  client: Client;
  adapter: DatabaseAdapter;
  schema: string;
  database: string;
  pgVersion: string;
  pgvectorVersion: string;
  cleanup(): Promise<void>;
}

/** Resolve the target PostgreSQL from the environment (never hardcoded). */
export async function resolvePgTarget(env: NodeJS.ProcessEnv = process.env): Promise<PgTarget | null> {
  if (env.TEST_PG_URL) return { connectionString: env.TEST_PG_URL };
  if (env.DATABASE_URL) return { connectionString: env.DATABASE_URL };
  if (env.PGHOST && env.PGUSER) {
    return {
      host: env.PGHOST,
      port: Number(env.PGPORT || 5432),
      user: env.PGUSER,
      password: env.PGPASSWORD ?? '',
      database: env.PGDATABASE || 'sa4e_db_uat',
    };
  }
  const { readUatConnection } = await import('../../../../../scripts/db/uat-db-lib.mjs');
  const stored = readUatConnection();
  return {
    host: stored.host,
    port: stored.port,
    user: stored.username,
    password: stored.password,
    database: env.KB_VECTOR_TARGET_DB || 'sa4e_db_uat',
  };
}

/** The adapter over the single client (a real DatabaseAdapter). */
export function pgAdapter(client: Client): DatabaseAdapter {
  return {
    getEngine: () => 'postgresql',
    isConnected: () => true,
    runAsync: async (sql: string, params: unknown[] = []) => {
      const res = await client.query(translatePlaceholders(sql), params);
      return { changes: res.rowCount, lastInsertRowid: 0 };
    },
    getAsync: async (sql: string, params: unknown[] = []) => {
      const res = await client.query(translatePlaceholders(sql), params);
      return res.rows[0];
    },
    allAsync: async (sql: string, params: unknown[] = []) => {
      const res = await client.query(translatePlaceholders(sql), params);
      return res.rows;
    },
    execAsync: async (sql: string) => { await client.query(sql); },
    transactionAsync: async <T>(fn: () => Promise<T>): Promise<T> => {
      await client.query('BEGIN');
      try {
        const out = await fn();
        await client.query('COMMIT');
        return out;
      } catch (err) {
        await client.query('ROLLBACK');
        throw err;
      }
    },
  } as unknown as DatabaseAdapter;
}

/**
 * Create the fixture.
 *
 * `null` is returned ONLY when the environment provides no PostgreSQL target
 * at all (no `TEST_PG_URL` / `DATABASE_URL` / `PG*` and no credential
 * store) — the suite then skips itself. A target that resolves but refuses
 * the connection is a REAL failure: the error is rethrown so the suite never
 * passes silently against a missing database.
 */
export async function createPgFixture(): Promise<PgFixture | null> {
  let target: PgTarget | null;
  try {
    target = await resolvePgTarget();
  } catch {
    return null; // no credential store — nothing to connect to
  }
  if (!target) return null;
  const client = target.connectionString
    ? new Client({ connectionString: target.connectionString })
    : new Client({
      host: target.host,
      port: target.port,
      user: target.user,
      password: target.password,
      database: target.database,
    });
  try {
    await client.connect();
  } catch (err) {
    throw new Error(
      `[SA4E-467] the PostgreSQL target is configured but unreachable: ${(err as Error).message}`,
    );
  }
  const info = await client.query(
    "SELECT current_database() AS db, version() AS v, (SELECT extversion FROM pg_extension WHERE extname='vector') AS ext");
  const ext = info.rows[0]?.ext;
  if (!ext) {
    await client.end().catch(() => undefined);
    throw new Error('[SA4E-467] the pgvector extension is missing on the target PostgreSQL');
  }
  const schema = `${FIXTURE_SCHEMA_PREFIX}${process.pid}_${Math.floor(Math.random() * 100000)}`;
  await client.query(`CREATE SCHEMA IF NOT EXISTS ${schema}`);
  // The fixture schema comes FIRST, `public` stays in the path so the
  // pgvector `vector` type (an extension type) remains resolvable.
  await client.query(`SET search_path TO ${schema}, public`);
  await createTables(client);
  return {
    client,
    adapter: pgAdapter(client),
    schema,
    database: info.rows[0].db,
    pgVersion: info.rows[0].v,
    pgvectorVersion: ext,
    cleanup: async () => {
      try {
        await client.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
      } finally {
        await client.end().catch(() => undefined);
      }
    },
  };
}
