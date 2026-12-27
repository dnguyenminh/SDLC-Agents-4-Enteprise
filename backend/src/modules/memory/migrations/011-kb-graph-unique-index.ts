/**
 * 011-kb-graph-unique-index — SA4E-471 (TDD §4.1.2), CONTROLLED-ONLY (never run by the boot path).
 * Adds the nullable chunk columns, de-duplicates existing edges (SQLite never had a unique key, so
 * `INSERT OR IGNORE` could duplicate), then creates the unique index that backs idempotency (AC-E.2).
 * Every statement is idempotent (IF NOT EXISTS / column probe) and runs outside a transaction (DDL).
 * The duplicate cleanup keeps the lowest id of each (source_id, target_id, relation).
 */
import type { DatabaseAdapter } from '../../../database/adapters/DatabaseAdapter.js';
import { DialectHelper } from '../../../database/dialect/DialectHelper.js';
/** Controlled version / name of this migration. */
export const KB_GRAPH_UNIQUE_VERSION = 11;
export const KB_GRAPH_UNIQUE_NAME = 'kb_graph_unique_index_and_chunk_cols';
/** Name of the unique index. */
export const KB_GRAPH_UNIQUE_INDEX = 'uq_kge_source_target_relation';
const CHUNK_COLUMNS = ['source_chunk_id', 'target_chunk_id'] as const;
/** Measured outcome of one apply. */
export interface KbGraphMigrationResult {
  readonly columnsAdded: string[];
  readonly duplicatesRemoved: number;
  readonly uniqueIndexReady: boolean;
}
/** Add the chunk columns that are missing (column probe — no ADD COLUMN IF NOT EXISTS on SQLite). */
async function addChunkColumns(db: DatabaseAdapter, dialect: DialectHelper): Promise<string[]> {
  const have = new Set((await db.allAsync<{ name: string }>(dialect.columnExistsQuery('knowledge_graph_edges'))).map((r) => r.name));
  const added: string[] = [];
  for (const column of CHUNK_COLUMNS) {
    if (have.has(column)) continue;
    await db.execAsync(`ALTER TABLE knowledge_graph_edges ADD COLUMN ${column} INTEGER DEFAULT NULL`);
    added.push(column);
  }
  return added;
}
/** Delete duplicate (source,target,relation) rows, keeping the lowest id. */
async function removeDuplicates(db: DatabaseAdapter): Promise<number> {
  const res = await db.runAsync(
    `DELETE FROM knowledge_graph_edges WHERE id NOT IN (SELECT MIN(id) FROM knowledge_graph_edges GROUP BY source_id, target_id, relation)`);
  return res.changes ?? 0;
}
/** Is the unique index present in the current schema? */
async function uniqueIndexExists(db: DatabaseAdapter, dialect: DialectHelper): Promise<boolean> {
  const sql = dialect.engine === 'postgresql'
    ? 'SELECT COUNT(*) AS cnt FROM pg_indexes WHERE indexname = ? AND schemaname = current_schema()'
    : "SELECT COUNT(*) AS cnt FROM sqlite_master WHERE type = 'index' AND name = ?";
  const row = await db.getAsync<{ cnt: number }>(sql, [KB_GRAPH_UNIQUE_INDEX]);
  return Number(row?.cnt ?? 0) > 0;
}
/** Apply migration 011 (idempotent; fails loud when the unique index is missing afterwards). */
export async function applyKbGraphMigration011(db: DatabaseAdapter): Promise<KbGraphMigrationResult> {
  const dialect = new DialectHelper(db.getEngine());
  const columnsAdded = await addChunkColumns(db, dialect);
  const duplicatesRemoved = await removeDuplicates(db);
  await db.execAsync(`CREATE UNIQUE INDEX IF NOT EXISTS ${KB_GRAPH_UNIQUE_INDEX} ON knowledge_graph_edges(source_id, target_id, relation)`);
  await db.execAsync('CREATE INDEX IF NOT EXISTS idx_kge_source_chunk ON knowledge_graph_edges(source_chunk_id)');
  await db.execAsync('CREATE INDEX IF NOT EXISTS idx_kge_target_chunk ON knowledge_graph_edges(target_chunk_id)');
  const uniqueIndexReady = await uniqueIndexExists(db, dialect);
  if (!uniqueIndexReady) throw new Error(`[migration-011] ${KB_GRAPH_UNIQUE_INDEX} is missing after the migration`);
  return { columnsAdded, duplicatesRemoved, uniqueIndexReady };
}
