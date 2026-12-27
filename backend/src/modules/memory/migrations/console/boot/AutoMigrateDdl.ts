/**
 * SA4E-479 — opt-in, DDL-ONLY boot auto-migrate (`AUTO_MIGRATE_DDL`, default OFF).
 *
 * Runs NOTHING unless the operator explicitly enables the flag, and even then only
 * idempotent `CREATE TABLE IF NOT EXISTS` / `CREATE INDEX IF NOT EXISTS` for schema
 * objects that are missing. ALTER / UPDATE / INSERT / backfill / re-embed statements
 * are filtered out by construction, so the prod zero-write invariant stays safe
 * (TDD §9, BR-03 fail-closed). Per-statement failures are logged LOUDLY and reported
 * in the result — never swallowed — and the console keeps refusing work through its
 * own guards until the schema is verified.
 */
import type pino from 'pino';
import type { DatabaseAdapter } from '../../../../../database/adapters/DatabaseAdapter.js';
import { buildChunkSchemaStatements } from '../../010-add-knowledge-chunk-ddl.js';
import { buildVersion22Statements } from '../../022-generation-tables-ddl.js';
import { consoleIdempotentDdl } from '../schema/ConsoleSchemaBootstrap.js';
import { indexExists, tableExists } from '../executors/support/schema-probe.js';

/** The opt-in environment flag (default OFF ⇒ zero-write prod invariant). */
export const AUTO_MIGRATE_DDL_ENV = 'AUTO_MIGRATE_DDL';

/** Strict truthy parsing — anything else (undefined, '', 'false', '0') is OFF. */
export function isAutoMigrateDdlEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  const raw = String(env[AUTO_MIGRATE_DDL_ENV] ?? '').trim().toLowerCase();
  return raw === 'true' || raw === '1' || raw === 'yes';
}

const TABLE_DDL = /^CREATE\s+TABLE\s+IF\s+NOT\s+EXISTS\s+([A-Za-z0-9_]+)/i;
const INDEX_DDL = /^CREATE\s+(?:UNIQUE\s+)?INDEX\s+IF\s+NOT\s+EXISTS\s+([A-Za-z0-9_]+)\s+ON\s+([A-Za-z0-9_]+)/i;

/** One idempotent DDL statement, parsed into the object it would create. */
export interface DdlStatement {
  readonly sql: string;
  readonly kind: 'table' | 'index';
  /** The table the statement creates (index statements name their base table). */
  readonly table: string;
  /** The object name logged in the startup message (table or index name). */
  readonly name: string;
}

/**
 * Keep ONLY `CREATE TABLE IF NOT EXISTS` / `CREATE INDEX IF NOT EXISTS`.
 * Every ALTER / UPDATE / INSERT / DELETE / DROP / CREATE EXTENSION candidate is
 * dropped here — the boot hook can therefore never write a data row or mutate a
 * live column, no matter which migration list feeds it.
 */
export function idempotentDdlOnly(statements: readonly string[]): DdlStatement[] {
  const out: DdlStatement[] = [];
  for (const sql of statements) {
    const table = TABLE_DDL.exec(sql);
    if (table) {
      out.push({ sql, kind: 'table', table: table[1], name: table[1] });
      continue;
    }
    const index = INDEX_DDL.exec(sql);
    if (index) out.push({ sql, kind: 'index', table: index[2], name: index[1] });
  }
  return out;
}

/**
 * The boot candidates: console tables + chunk (010) + generation (022) schema DDL.
 * Migration 020 is deliberately NOT a boot candidate: its only idempotent statement
 * (`idx_kcv_project_id`) indexes a column created by a non-idempotent
 * `ALTER TABLE ... ADD COLUMN`, so it would fail on every boot. 020 stays a guarded
 * console migration (plan → apply → verify) like 009/011/022.
 */
export function bootDdlCandidates(engine: 'sqlite' | 'postgresql'): DdlStatement[] {
  return idempotentDdlOnly([
    ...consoleIdempotentDdl(),
    ...buildChunkSchemaStatements(engine),
    ...buildVersion22Statements(engine),
  ]);
}

export interface AutoMigrateFailure { readonly name: string; readonly message: string; }

export interface AutoMigrateResult {
  readonly enabled: boolean;
  /** Objects actually created by this run (empty when the flag is off). */
  readonly applied: readonly string[];
  /** Objects that were already present (no write issued). */
  readonly skipped: readonly string[];
  /** Loud, non-swallowed statement failures. */
  readonly failed: readonly AutoMigrateFailure[];
  readonly candidateCount: number;
}

/**
 * Apply the missing idempotent DDL of the console/chunk/generation families.
 * @param env injectable for tests; defaults to the real process environment
 */
export async function runAutoMigrateDdl(
  db: DatabaseAdapter, logger: pino.Logger, env: NodeJS.ProcessEnv = process.env,
): Promise<AutoMigrateResult> {
  if (!isAutoMigrateDdlEnabled(env)) {
    logger.info('SA4E-479: AUTO_MIGRATE_DDL is off — boot DDL auto-migrate skipped (zero-write invariant kept)');
    return { enabled: false, applied: [], skipped: [], failed: [], candidateCount: 0 };
  }
  const engine = db.getEngine() === 'postgresql' ? 'postgresql' : 'sqlite';
  const candidates = bootDdlCandidates(engine);
  const applied: string[] = [];
  const skipped: string[] = [];
  const failed: AutoMigrateFailure[] = [];
  for (const statement of candidates) {
    try {
      if (await objectPresent(db, statement)) { skipped.push(statement.name); continue; }
      await db.execAsync(statement.sql);
      applied.push(statement.name);
      logger.info({ migration: statement.name, kind: statement.kind },
        'SA4E-479: boot auto-migrate applied idempotent DDL');
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      failed.push({ name: statement.name, message });
      logger.error({ err, migration: statement.name },
        'SA4E-479: boot auto-migrate DDL failed (loud, not swallowed; console guards stay fail-closed)');
    }
  }
  logger.info({ applied: applied.length, skipped: skipped.length, failed: failed.length },
    'SA4E-479: boot auto-migrate finished (DDL-only — no backfill, no re-embed)');
  return { enabled: true, applied, skipped, failed, candidateCount: candidates.length };
}

/** Is the object already there? An index whose base table is missing is NOT applied. */
async function objectPresent(db: DatabaseAdapter, statement: DdlStatement): Promise<boolean> {
  if (statement.kind === 'table') return tableExists(db, statement.table);
  if (!(await tableExists(db, statement.table))) return true; // skip, base table absent
  return indexExists(db, statement.name);
}
