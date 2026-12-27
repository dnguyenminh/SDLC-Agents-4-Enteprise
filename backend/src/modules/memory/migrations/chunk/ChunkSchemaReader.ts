/**
 * The DatabaseAdapter-backed reader of the chunk schema.
 *
 * SA4E-460 / C2 (TDD §4.6). READ ONLY: two SELECTs, no mutation, no
 * transaction. The reader is the only place that knows how the live schema is
 * inspected — the verdict logic stays engine-agnostic.
 */

import type { DatabaseAdapter, DatabaseEngine } from '../../../../database/adapters/DatabaseAdapter.js';
import { DialectHelper } from '../../../../database/dialect/DialectHelper.js';
import type { ChunkMigrationEngine } from '../010-add-knowledge-chunk-ddl.js';
import type { ChunkSchemaReader } from './ChunkSchemaReconciler.js';
import type { ChunkSchemaLedgerRow } from './ChunkSchemaLedger.js';
import pino from 'pino';
const logger = pino({ name: 'chunk-schema-reader' });

/** The ledger columns the reconciler reads. */
const LEDGER_COLUMNS = 'version, name, applied_at, applied_by, backup_ref, statement_count, checksum';

/** A ledger row as returned by the driver. */
interface LedgerRowShape {
  version: number;
  name: string;
  applied_at: string;
  applied_by: string;
  backup_ref: string;
  statement_count: number;
  checksum: string;
}

/** Build a reader over a live database adapter. */
export function createAdapterSchemaReader(db: DatabaseAdapter): ChunkSchemaReader {
  const dialect = new DialectHelper(db.getEngine());
  return {
    tableExists: (table: string) => tableExists(db, dialect, table),
    readLedgerRow: (version: number) => readLedgerRow(db, version),
    // SA4E-461 Wave 2 — version-20 drift detection (TDD §4.4).
    columnExists: (table: string, column: string) => columnExists(db, dialect, table, column),
  };
}

/**
 * The chunk migration engine of an adapter.
 *
 * The chunk schema supports SQLite and PostgreSQL only — an unknown engine
 * falls back to the SQLite statement list (the conservative branch).
 */
export function toChunkMigrationEngine(engine: DatabaseEngine): ChunkMigrationEngine {
  return engine === 'postgresql' ? 'postgresql' : 'sqlite';
}

/** Does the named table exist in the CURRENT schema? */
async function tableExists(
  db: DatabaseAdapter, dialect: DialectHelper, table: string,
): Promise<boolean> {
  const rows = await db.allAsync<{ name?: string; table_name?: string }>(dialect.tableExistsQuery(table));
  return rows.length > 0;
}

/**
 * Does the named column exist in the CURRENT schema? (SA4E-461 Wave 2 —
 * the version-20 `knowledge_chunk_vector.project_id` drift probe.)
 * A failing probe reports ABSENT (fail-closed toward the drift verdict).
 */
async function columnExists(
  db: DatabaseAdapter, dialect: DialectHelper, table: string, column: string,
): Promise<boolean> {
  try {
    const rows = await db.allAsync<{ name?: string; column_name?: string }>(dialect.columnExistsQuery(table));
    return rows.some((row) => (row.name ?? row.column_name) === column);
  } catch (err) {
    logger.warn({ err, table, column }, '[chunk-schema-reader] column probe failed — reported ABSENT (fail closed)');
    return false;
  }
}

/** The ledger row of the version — `null` when the table or the row is absent. */
async function readLedgerRow(
  db: DatabaseAdapter, version: number,
): Promise<ChunkSchemaLedgerRow | null> {
  try {
    const row = await db.getAsync<LedgerRowShape>(
      `SELECT ${LEDGER_COLUMNS} FROM kb_schema_ledger WHERE version = ?`,
      [version],
    );
    return row ? mapLedgerRow(row) : null;
  } catch (err) {
    logger.warn({ err, version }, '[chunk-schema-reader] ledger read failed — reported as no ledger row');
    return null;
  }
}

/** Map the driver row onto the ledger row of the contract. */
function mapLedgerRow(row: LedgerRowShape): ChunkSchemaLedgerRow {
  return {
    version: Number(row.version),
    name: String(row.name),
    applied_at: String(row.applied_at),
    applied_by: String(row.applied_by),
    backup_ref: String(row.backup_ref),
    statement_count: Number(row.statement_count),
    checksum: String(row.checksum),
  };
}
