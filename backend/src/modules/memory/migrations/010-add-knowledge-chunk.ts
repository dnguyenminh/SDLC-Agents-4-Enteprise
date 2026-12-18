/**
 * 010-add-knowledge-chunk — the controlled chunk migration — SA4E-460 / C2.
 *
 * TDD §4.6: ONE controlled transaction per version. The DDL of version 010
 * and the ledger row of version 010 are written in the SAME transaction — a
 * half-applied version can never be observed.
 *
 * The migration is additive, idempotent and FORWARD-ONLY: there is no
 * rollback (`KB_CHUNK_ROLLBACK_NOT_SUPPORTED`).
 *
 * This module is NEVER called by the boot path — only the controlled CLI
 * (`kb:chunk:migrate:apply`) and the controlled registry may invoke it.
 */

import type { DatabaseAdapter } from '../../../database/adapters/DatabaseAdapter.js';
import { DialectHelper } from '../../../database/dialect/DialectHelper.js';
import {
  CHUNK_MIGRATION_VERSION, buildCanonicalVersion10Statements,
  type ChunkMigrationEngine,
} from './010-add-knowledge-chunk-ddl.js';
import {
  buildChunkLedgerRow, type ChunkSchemaLedgerRow,
} from './chunk/ChunkSchemaLedger.js';

/** The options of one controlled apply. */
export interface ChunkMigrationOptions {
  /** The actor that applies the version (the ledger `applied_by`). */
  readonly appliedBy: string;
  /** The reference of the verified backup (the ledger `backup_ref`). */
  readonly backupRef: string;
  /** The applied timestamp — injectable for a deterministic test. */
  readonly appliedAt?: string;
}

/** The measured outcome of one controlled apply. */
export interface ChunkMigrationResult {
  readonly engine: string;
  readonly version: number;
  readonly statementsExecuted: number;
  readonly statementsSkipped: readonly string[];
  readonly ledger: ChunkSchemaLedgerRow;
}

/**
 * Apply version 010 — the DDL and the ledger row in ONE transaction.
 *
 * The canonical statement list is the checksum source: it is engine-aware and
 * independent of what already existed in the catalogue.
 */
export async function applyChunkMigration(
  db: DatabaseAdapter, options: ChunkMigrationOptions,
): Promise<ChunkMigrationResult> {
  const engine = db.getEngine() as ChunkMigrationEngine;
  const canonical = buildCanonicalVersion10Statements(engine);
  const executable = await filterExistingColumns(db, engine, canonical);
  const ledger = buildChunkLedgerRow({
    appliedBy: options.appliedBy,
    backupRef: options.backupRef,
    statements: canonical,
    appliedAt: options.appliedAt,
  });
  await db.transactionAsync(() => executeVersion(db, executable, ledger));
  return buildMigrationResult(engine, executable, canonical, ledger);
}

/** Execute the DDL of the version and write its ledger row — ONE transaction. */
async function executeVersion(
  db: DatabaseAdapter, statements: readonly string[], ledger: ChunkSchemaLedgerRow,
): Promise<void> {
  for (const statement of statements) await db.execAsync(statement);
  await writeLedgerRow(db, ledger);
}

/** The measured outcome of the controlled apply. */
function buildMigrationResult(
  engine: string, executable: readonly string[], canonical: readonly string[], ledger: ChunkSchemaLedgerRow,
): ChunkMigrationResult {
  const executed = new Set(executable);
  return {
    engine,
    version: CHUNK_MIGRATION_VERSION,
    statementsExecuted: executable.length,
    statementsSkipped: canonical.filter((statement) => !executed.has(statement)),
    ledger,
  };
}

/** Write the ledger row — idempotent (one row per controlled version). */
async function writeLedgerRow(db: DatabaseAdapter, ledger: ChunkSchemaLedgerRow): Promise<void> {
  const dialect = new DialectHelper(db.getEngine());
  const columns = ['version', 'name', 'applied_at', 'applied_by', 'backup_ref', 'statement_count', 'checksum'];
  const sql = dialect.insertIgnore('kb_schema_ledger', columns, 'version');
  await db.runAsync(sql, [
    ledger.version, ledger.name, ledger.applied_at, ledger.applied_by,
    ledger.backup_ref, ledger.statement_count, ledger.checksum,
  ]);
}

/**
 * Drop the ALTER statements whose column already exists.
 *
 * SQLite has no `ADD COLUMN IF NOT EXISTS` — the column existence is probed
 * with `PRAGMA table_info` (the pattern of migration 009). PostgreSQL keeps
 * every statement: `IF NOT EXISTS` makes them idempotent.
 */
async function filterExistingColumns(
  db: DatabaseAdapter, engine: ChunkMigrationEngine, statements: readonly string[],
): Promise<string[]> {
  if (engine !== 'sqlite') return [...statements];
  const columns = await readSqliteColumns(db);
  const executable: string[] = [];
  for (const statement of statements) {
    const parsed = parseAlterColumn(statement);
    if (!parsed || !columns.get(parsed.table)?.has(parsed.column)) executable.push(statement);
  }
  return executable;
}

/** The columns of `memory_audit` and `search_log` in the live SQLite schema. */
async function readSqliteColumns(db: DatabaseAdapter): Promise<Map<string, Set<string>>> {
  const result = new Map<string, Set<string>>();
  for (const table of ['memory_audit', 'search_log']) {
    const rows = await db.allAsync<{ name: string }>(`PRAGMA table_info('${table}')`);
    result.set(table, new Set(rows.map((row) => row.name)));
  }
  return result;
}

/** Parse `ALTER TABLE <t> ADD COLUMN <c> ...` — `null` for other statements. */
function parseAlterColumn(statement: string): { table: string; column: string } | null {
  const match = /^ALTER TABLE\s+(\w+)\s+ADD COLUMN\s+(\w+)/i.exec(statement.trim());
  return match ? { table: match[1], column: match[2] } : null;
}
