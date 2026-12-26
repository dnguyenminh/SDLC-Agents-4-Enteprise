/**
 * SA4E-479 FEAT-003 — execution contexts and the synthetic env of the Migrations console.
 * PostgreSQL work runs on a DEDICATED pool (the executors' advisory locks and `$1` queries need
 * one connection for their whole lifetime); SQLite uses the shared adapter with no connection.
 * The env is synthetic (TDD D2): `process.env` is never mutated.
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { DatabaseAdapter } from '../../../database/adapters/DatabaseAdapter.js';
import { getActiveDbConfig } from '../../../admin/db/core.js';
import type { ExecEnv, PgQueryClient } from '../../../modules/memory/migrations/console/models/ExecutorContract.js';
import type { MigrationDescriptor } from '../../../modules/memory/migrations/console/models/MigrationDescriptor.js';
import type { TargetInfo } from '../../../modules/memory/migrations/console/models/MigrationStatus.js';
import type { OpenedContext } from '../../../modules/memory/migrations/console/models/JobRunnerTypes.js';
import { ConsoleError } from '../../../modules/memory/migrations/console/models/ConsoleError.js';
import { buildGateEnv } from '../../../modules/memory/migrations/console/guards/GateEnvBuilder.js';
import { getGateFamily } from '../../../modules/memory/migrations/console/guards/GateFamily.js';
import { defaultBackupDir } from '../../../modules/memory/migrations/console/backup/backup-archive.mjs';

/** Unsafe search_path values are refused (same rule as PostgresAdapter). */
const SEARCH_PATH_RE = /^[A-Za-z_][A-Za-z0-9_,\s"]*$/;

/** The PostgreSQL connection parameters of the server's own database (never client input). */
export interface PgParams {
  readonly host: string;
  readonly port: number;
  readonly user: string;
  readonly password: string;
  readonly database: string;
  readonly ssl: boolean;
  readonly searchPath?: string;
}

/** Read the active PostgreSQL parameters from database.json. @throws ConsoleError TARGET_UNKNOWN */
export function postgresParams(): PgParams {
  const cfg = getActiveDbConfig() as Record<string, unknown>;
  if (cfg.engine !== 'postgresql' || typeof cfg.host !== 'string') {
    throw new ConsoleError('TARGET_UNKNOWN', 'no PostgreSQL connection configuration is active');
  }
  const searchPath = typeof cfg.searchPath === 'string' ? cfg.searchPath : undefined;
  if (searchPath !== undefined && !SEARCH_PATH_RE.test(searchPath)) {
    throw new ConsoleError('TARGET_UNKNOWN', 'the configured search_path is not safe');
  }
  return {
    host: cfg.host, port: Number(cfg.port), user: String(cfg.username ?? ''),
    password: String(cfg.password ?? ''), database: String(cfg.database ?? ''),
    ssl: cfg.ssl === true, ...(searchPath !== undefined ? { searchPath } : {}),
  };
}

/** Open a dedicated single-connection pool as the job's `PgQueryClient`. */
async function openPgConnection(p: PgParams): Promise<PgQueryClient> {
  const { Pool } = await import('pg');
  const pool = new Pool({
    host: p.host, port: p.port, user: p.user, password: p.password, database: p.database,
    ssl: p.ssl ? { rejectUnauthorized: false } : false, max: 1,
    ...(p.searchPath ? { options: `-c search_path=${p.searchPath}` } : {}),
  });
  await pool.query('SELECT 1');
  return pool as unknown as PgQueryClient & { end(): Promise<void> };
}

/**
 * Open one execution context: a dedicated pool on PostgreSQL, the shared adapter on SQLite.
 * `close()` always ends the pool (the runner calls it in its finally).
 */
export async function openExecContext(
  db: DatabaseAdapter, target: TargetInfo, env: ExecEnv, signal: AbortSignal,
): Promise<OpenedContext> {
  if (target.engine !== 'postgresql') {
    return { ctx: { db, connection: null, env, target, signal }, close: async () => undefined };
  }
  const conn = await openPgConnection(postgresParams());
  return {
    ctx: { db, connection: conn, env, target, signal },
    close: async () => { await (conn as unknown as { end(): Promise<void> }).end(); },
  };
}

/** The env a plan / verify / fingerprint / job run uses for one migration (TDD D2, check 13). */
export function syntheticEnv(
  descriptor: MigrationDescriptor, target: TargetInfo, appliedBy: string, projectId: string,
): Record<string, string> {
  const env = buildGateEnv(getGateFamily(descriptor.gateFamily), {
    database: target.database, isProduction: target.isProduction,
    backupVerified: true, appliedBy, backupRef: 'console-backup',
  });
  // The backlog family is project-scoped (D-SEC-02); the SAME scope must be used at plan and at
  // apply time so the live state fingerprint matches the stored plan hash.
  if (descriptor.gateFamily === 'backlog' && projectId) env.KB_BACKLOG_PROJECT = projectId;
  return env;
}

/** Add the project scope to a guard-passed env (apply time); no-op for other families. */
export function withProjectScope(
  env: Readonly<Record<string, string>>, descriptor: MigrationDescriptor, projectId: string,
): Record<string, string> {
  if (descriptor.gateFamily !== 'backlog' || !projectId) return { ...env };
  return { ...env, KB_BACKLOG_PROJECT: projectId };
}

/** The backup directory: `MIGRATION_BACKUP_DIR` or the shared `backend/backups` default (TDD 8). */
export function resolveBackupDir(): string {
  const fromEnv = process.env.MIGRATION_BACKUP_DIR;
  if (fromEnv) return path.resolve(fromEnv);
  // backend root = four levels up from src/server/routes/admin (same default as `db:backup`).
  const backendRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..');
  return defaultBackupDir(backendRoot);
}