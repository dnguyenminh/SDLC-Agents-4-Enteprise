/**
 * SA4E-467 / SA4E-479 — the pre-flight and the advisory lock of the `kb:vector:*` family
 * (moved from scripts/kb-vector-store/lib/kb-vector-db.mjs; the CLI keeps the connection).
 * Every abort is a refusal before any DDL / DML.
 */
import { checkTargetDatabase, checkWriteGuards, targetDatabase } from '../../../../vector/cli-contract.js';
import type { ExecEnv, PgQueryClient } from '../../models/ExecutorContract.js';
import { compareSemver, RefusalError } from './vector-errors.js';

/** The minimum PostgreSQL major version (TDD §4.3). */
export const MIN_PG_MAJOR = 12;
/** The minimum pgvector version (TDD §4.3). */
export const MIN_PGVECTOR = '0.5.0';
/** The advisory-lock key of the vector runs (TDD §4.8.2.1 P-7); shared by CLI and console. */
export const ADVISORY_LOCK_KEY = 'sa4e_kb_vector_migration';

/** A measured vector connection. */
export interface VectorConn {
  readonly client: PgQueryClient;
  readonly measuredDatabase: string;
  readonly pgVersion: string;
  readonly source: string;
}

/** `KB_VECTOR_MIN_PG_MAJOR` may only LOWER the gate, never raise it. */
export function resolveMinPgMajor(env: ExecEnv): number {
  const raw = Number.parseInt((env.KB_VECTOR_MIN_PG_MAJOR ?? '').trim(), 10);
  if (!Number.isFinite(raw) || raw <= 0) return MIN_PG_MAJOR;
  return Math.min(raw, MIN_PG_MAJOR);
}

/** `KB_VECTOR_MIN_PGVECTOR` may only LOWER the gate, never raise it. */
export function resolveMinPgvector(env: ExecEnv): string {
  const raw = (env.KB_VECTOR_MIN_PGVECTOR ?? '').trim();
  if (!raw) return MIN_PGVECTOR;
  return compareSemver(raw, MIN_PGVECTOR) < 0 ? raw : MIN_PGVECTOR;
}

/** Target allow-list (every mode) and write + backup guards (APPLY). */
function assertGuards(conn: VectorConn, env: ExecEnv, requireWrite: boolean): void {
  const e = env as Record<string, string | undefined>;
  const dbGuard = checkTargetDatabase(e, conn.measuredDatabase);
  if (!dbGuard.ok) throw new RefusalError(dbGuard.code ?? 'KB_VECTOR_REFUSED', dbGuard.reason ?? 'refused', { measuredDatabase: conn.measuredDatabase });
  if (!requireWrite) return;
  const writeGuard = checkWriteGuards(e);
  if (!writeGuard.ok) throw new RefusalError(writeGuard.code ?? 'KB_VECTOR_REFUSED', writeGuard.reason ?? 'refused', { target: targetDatabase(e) });
}

/** PostgreSQL major version gate. */
function assertPgMajor(conn: VectorConn, env: ExecEnv): { pgMajor: number; minPgMajor: number } {
  const pgMajor = Number(/PostgreSQL\s+(\d+)/i.exec(conn.pgVersion)?.[1] ?? 0);
  const minPgMajor = resolveMinPgMajor(env);
  if (pgMajor < minPgMajor) {
    throw new RefusalError('KB_VECTOR_UNSUPPORTED_PG_VERSION',
      `PostgreSQL ${minPgMajor}+ is required (measured ${conn.pgVersion})`, { pgMajor });
  }
  return { pgMajor, minPgMajor };
}

/** pgvector presence + minimum version gate. */
async function assertPgvector(conn: VectorConn, env: ExecEnv): Promise<{ pgvectorVersion: string; minPgvector: string }> {
  const ext = await conn.client.query("SELECT extversion FROM pg_extension WHERE extname = 'vector'");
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
  return { pgvectorVersion, minPgvector };
}

/** The pre-flight (TDD §4.8.2.1 P-1 … P-8); returns the measured engine block of the report. */
export async function preflight(conn: VectorConn, env: ExecEnv, { requireWrite }: { requireWrite: boolean }) {
  assertGuards(conn, env, requireWrite);
  const { pgMajor, minPgMajor } = assertPgMajor(conn, env);
  const { pgvectorVersion, minPgvector } = await assertPgvector(conn, env);
  return {
    pgVersion: conn.pgVersion, pgMajor, pgvectorVersion, minPgMajor, minPgvector,
    database: conn.measuredDatabase, host: conn.source, endpoint: `${conn.source}:${conn.measuredDatabase}`,
    target: conn.measuredDatabase === 'sa4e_db' ? 'prod' : 'uat',
  };
}

/** Take the advisory lock (P-7); false = another run holds it. */
export async function takeAdvisoryLock(client: PgQueryClient): Promise<boolean> {
  const res = await client.query('SELECT pg_try_advisory_lock(hashtext($1)) AS locked', [ADVISORY_LOCK_KEY]);
  return Boolean(res.rows[0]?.locked);
}

/** Release the advisory lock. */
export async function releaseAdvisoryLock(client: PgQueryClient): Promise<void> {
  await client.query('SELECT pg_advisory_unlock(hashtext($1))', [ADVISORY_LOCK_KEY]);
}
