/**
 * kb-vector-lib.mjs — the shared runtime of the `kb:vector:*` scripts.
 *
 * SA4E-467 (TDD §4.8.2.1, §4.8). It owns:
 *   - the connection resolution (env first, then the repo credential store)
 *   - the pre-flight checks (P-1 … P-8) — every abort is a non-zero exit,
 *     a single reason line and ZERO writes
 *   - the advisory lock (P-7) and the self-proving header
 *
 * The PURE parts of the contract live in
 * `backend/src/modules/memory/vector/cli-contract.ts` (unit-tested there);
 * this module only wires them to the `pg` driver.
 */
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { Client } from 'pg';
import { readUatConnection } from '../db/uat-db-lib.mjs';
import {
  buildHeader,
  checkTargetDatabase,
  checkWriteGuards,
  resolveMode,
  targetDatabase,
} from '../../src/modules/memory/vector/cli-contract.ts';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const BACKEND_ROOT = path.resolve(HERE, '..', '..');
export const REPO_ROOT = path.resolve(BACKEND_ROOT, '..');
export const EVIDENCE_DIR = path.join(REPO_ROOT, 'documents', 'SA4E-467', 'evidence');

/** The minimum PostgreSQL major version (TDD §4.3). */
export const MIN_PG_MAJOR = 12;
/** The minimum pgvector version (TDD §4.3). */
export const MIN_PGVECTOR = '0.5.0';
/** The advisory-lock key of the migration (TDD §4.8.2.1 P-7). */
export const ADVISORY_LOCK_KEY = 'sa4e_kb_vector_migration';

/** A refusal — the CLI prints the reason and exits with the code. */
export class RefusalError extends Error {
  constructor(code, message, measured = {}) {
    super(message);
    this.code = code;
    this.measured = measured;
  }
}

/** Print the self-proving header — ALWAYS the first stdout line. */
export function printHeader(argv, env, mode) {
  console.log(buildHeader(argv, env, mode));
}

/** Print one reason line on stderr and exit with the refusal code (2). */
export function refuse(err) {
  const code = err?.code ?? 'KB_VECTOR_REFUSED';
  console.error(`[kb-vector] ${code}: ${err?.message ?? 'refused'}`);
  process.exit(2);
}

/** Compare two `major.minor.patch` strings; returns <0, 0, >0. */
export function compareSemver(a, b) {
  const pa = String(a).split('.').map(Number);
  const pb = String(b).split('.').map(Number);
  for (let i = 0; i < 3; i += 1) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (d !== 0) return d;
  }
  return 0;
}

/**
 * Resolve the connection.
 *
 * Channel 1 — `DATABASE_URL` (the endpoint comes from the environment).
 * Channel 2 — the standard `PG*` environment variables.
 * Channel 3 — the repo credential store (`backend/.code-intel/database.json`).
 *
 * NEVER a hardcoded host / port / password.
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
  if (pgMajor < MIN_PG_MAJOR) {
    throw new RefusalError('KB_VECTOR_UNSUPPORTED_PG_VERSION',
      `PostgreSQL ${MIN_PG_MAJOR}+ is required (measured ${conn.pgVersion})`, { pgMajor });
  }
  const ext = await conn.client.query(
    "SELECT extversion FROM pg_extension WHERE extname = 'vector'",
  );
  const pgvectorVersion = ext.rows[0]?.extversion ?? '';
  if (!pgvectorVersion) {
    throw new RefusalError('KB_VECTOR_NO_PGVECTOR',
      'the pgvector extension is missing — install it before running this script', { database: conn.measuredDatabase });
  }
  if (compareSemver(pgvectorVersion, MIN_PGVECTOR) < 0) {
    throw new RefusalError('KB_VECTOR_PGVECTOR_TOO_OLD',
      `pgvector ${MIN_PGVECTOR}+ is required (measured ${pgvectorVersion})`, { pgvectorVersion });
  }
  return {
    pgVersion: conn.pgVersion,
    pgMajor,
    pgvectorVersion,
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

/** The mode resolution + the conflict refusal, shared by every script. */
export function resolveScriptMode(argv, env) {
  const resolution = resolveMode(argv, env);
  if (resolution.conflict) {
    throw new RefusalError('KB_VECTOR_MODE_CONFLICT', resolution.reason ?? 'mode conflict');
  }
  return resolution;
}

/** Write an evidence artefact under `documents/SA4E-467/evidence/`. */
export function writeEvidence(filename, content) {
  fs.mkdirSync(EVIDENCE_DIR, { recursive: true });
  const target = path.join(EVIDENCE_DIR, filename);
  fs.writeFileSync(target, content, 'utf8');
  return target;
}

/** A checksum over the given rows (the idempotency guard, TDD §4.8.2). */
export function checksumOf(rows) {
  const hash = createHash('sha256');
  for (const row of rows) hash.update(String(row));
  return `sha256:${hash.digest('hex')}`;
}
