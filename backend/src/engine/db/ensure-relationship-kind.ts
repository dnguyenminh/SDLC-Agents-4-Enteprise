/**
 * SA4E-454 — Bring an EXISTING SQLite `relationships` table to the canonical
 * relationship-kind contract.
 *
 * SQLite cannot ALTER a CHECK constraint, so the table is rebuilt with the
 * documented repo precedent (create-new → copy → drop → rename), the same
 * pattern used for `pending_tasks` (HttpServerDbBootstrap.rebuildPendingTasksWithoutFk)
 * and `body_embeddings` (migration-ensures.ensureBodyEmbeddingsUpsertIndex).
 *
 * The rebuild preserves the ORIGINAL table definition (columns, FKs, types) and
 * only swaps the `CHECK(kind IN (…))` clause, so no data and no column is lost.
 */

import pino from 'pino';
import type { DatabaseAdapter } from '../../database/adapters/DatabaseAdapter.js';
import {
  hasCanonicalRelationshipKindCheck,
  parseRelationshipKindCheck,
  relationshipKindCheckClause,
} from '../graph/relationship-kinds.js';

const logger = pino({ name: 'sa4e-454-relationship-kind' });

const TABLE = 'relationships';
const NEW_TABLE = 'relationships_sa4e454_new';

/** Matches the existing `CHECK(kind IN (…))` clause (spacing tolerant). */
const KIND_CHECK_RE = /CHECK\s*\(\s*kind\s+IN\s*\([^)]*\)\s*\)/i;

/**
 * Ensure the `relationships` table carries the canonical kind CHECK.
 * No-op for non-SQLite engines, for a missing table (the CREATE DDL already
 * uses the canonical clause) and for a table without any kind CHECK.
 * @returns true when the table was rebuilt.
 */
export async function ensureRelationshipKindConstraint(db: DatabaseAdapter): Promise<boolean> {
  if (db.getEngine() !== 'sqlite') return false;
  const ddl = await readTableDdl(db);
  if (!ddl) return false;
  if (hasCanonicalRelationshipKindCheck(ddl)) return false;
  if (!parseRelationshipKindCheck(ddl)) return false;
  await rebuildRelationshipsTable(db, ddl);
  return true;
}

/** Read the CREATE TABLE statement of `relationships` (null when absent). */
async function readTableDdl(db: DatabaseAdapter): Promise<string | null> {
  const row = await db.getAsync<{ sql: string | null }>(
    `SELECT sql FROM sqlite_master WHERE type='table' AND name=?`, [TABLE],
  );
  return row?.sql ?? null;
}

/**
 * Rebuild the table with the canonical CHECK clause.
 *
 * Runs in one transaction: a failure rolls back and leaves the old table intact.
 * Foreign-key enforcement is suspended for the copy only (and restored right
 * after) so a legacy DB that contains orphaned edges is still rebuilt instead
 * of failing the whole migration pass — the FK clauses themselves are kept.
 */
async function rebuildRelationshipsTable(db: DatabaseAdapter, ddl: string): Promise<void> {
  const columns = await readColumns(db);
  const indexes = await readIndexDdl(db);
  const newDdl = buildRebuildDdl(ddl);
  const fkEnabled = await readForeignKeysEnabled(db);
  await db.execAsync('PRAGMA foreign_keys = OFF');
  try {
    await db.transactionAsync(async () => {
      await copyIntoReplacementTable(db, columns, newDdl);
      await db.execAsync(`DROP TABLE ${TABLE}`);
      await db.execAsync(`ALTER TABLE ${NEW_TABLE} RENAME TO ${TABLE}`);
      for (const sql of indexes) await db.execAsync(sql);
    });
  } finally {
    await db.execAsync(`PRAGMA foreign_keys = ${fkEnabled ? 'ON' : 'OFF'}`);
  }
  logger.info(`[sa4e-454] relationships table rebuilt with canonical kind CHECK (${columns.length} columns)`);
}

/** Create the replacement table and copy every row of the old one into it. */
async function copyIntoReplacementTable(db: DatabaseAdapter, columns: string[], newDdl: string): Promise<void> {
  await db.execAsync(`DROP TABLE IF EXISTS ${NEW_TABLE}`);
  await db.execAsync(newDdl);
  const cols = columns.join(',');
  await db.execAsync(`INSERT INTO ${NEW_TABLE} (${cols}) SELECT ${cols} FROM ${TABLE}`);
}

/** Whether foreign-key enforcement is currently ON (0/1). */
async function readForeignKeysEnabled(db: DatabaseAdapter): Promise<boolean> {
  const row = await db.getAsync<{ foreign_keys: number }>('PRAGMA foreign_keys');
  return Number(row?.foreign_keys ?? 0) === 1;
}

/** Column names of `relationships`, in declaration order. */
async function readColumns(db: DatabaseAdapter): Promise<string[]> {
  const rows = await db.allAsync<{ name: string }>(`PRAGMA table_info('${TABLE}')`);
  return rows.map((row) => row.name);
}

/** CREATE INDEX statements of `relationships` (captured before the drop). */
async function readIndexDdl(db: DatabaseAdapter): Promise<string[]> {
  const rows = await db.allAsync<{ sql: string | null }>(
    `SELECT sql FROM sqlite_master WHERE type='index' AND tbl_name=? AND sql IS NOT NULL`, [TABLE],
  );
  return rows.map((row) => row.sql as string);
}

/**
 * Build the CREATE TABLE statement for the replacement table: the original DDL
 * with the table name swapped and the kind CHECK replaced by the canonical one.
 */
export function buildRebuildDdl(ddl: string): string {
  const renamed = ddl.replace(
    /CREATE\s+TABLE\s+(IF\s+NOT\s+EXISTS\s+)?relationships\b/i,
    (_match, ifNotExists: string | undefined) => `CREATE TABLE ${ifNotExists ?? ''}${NEW_TABLE}`,
  );
  return renamed.replace(KIND_CHECK_RE, relationshipKindCheckClause());
}
