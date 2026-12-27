/**
 * SA4E-471 — portable edge writer for knowledge_graph_edges.
 * Root cause of the empty production graph: the PostgreSQL insert used
 * `ON CONFLICT (source_id, target_id, relation)` but the shipped schema has no unique constraint,
 * so every insert raised and the non-blocking caller only logged. This writer uses
 * `INSERT ... SELECT ... WHERE NOT EXISTS`, which needs no constraint and is idempotent on both engines.
 */
import type { DatabaseAdapter } from '../../../database/adapters/DatabaseAdapter.js';
import { DialectHelper } from '../../../database/dialect/DialectHelper.js';
import type { IngestGraphEdge } from '../engine/models/EdgeTypes.js';
/** Per-adapter memo of "the chunk columns exist" (only a positive answer is cached). */
const chunkColumns = new WeakMap<DatabaseAdapter, boolean>();
/** Do source_chunk_id / target_chunk_id exist (migration 011 or a fresh schema)? */
export async function hasChunkColumns(db: DatabaseAdapter): Promise<boolean> {
  if (chunkColumns.get(db)) return true;
  const rows = await db.allAsync<{ name: string }>(new DialectHelper(db.getEngine()).columnExistsQuery('knowledge_graph_edges'));
  const names = new Set(rows.map((r) => r.name));
  const present = names.has('source_chunk_id') && names.has('target_chunk_id');
  if (present) chunkColumns.set(db, true);
  return present;
}
/** Per-adapter memo of "knowledge_graph_edges exists" (only a positive answer is cached). */
const edgeTable = new WeakMap<DatabaseAdapter, boolean>();
/** Does knowledge_graph_edges exist (always in the shipped schema; absent in minimal test stores)? */
export async function hasEdgeTable(db: DatabaseAdapter): Promise<boolean> {
  if (edgeTable.get(db)) return true;
  const rows = await db.allAsync(new DialectHelper(db.getEngine()).tableExistsQuery('knowledge_graph_edges'));
  if (rows.length > 0) edgeTable.set(db, true);
  return rows.length > 0;
}
const EXISTS = 'WHERE NOT EXISTS (SELECT 1 FROM knowledge_graph_edges WHERE source_id = ? AND target_id = ? AND relation = ?)';
/** SQL + params of one idempotent insert (chunk columns only when present). */
function buildInsert(e: IngestGraphEdge, withChunks: boolean): { sql: string; params: unknown[] } {
  const head = [e.sourceId, e.targetId, e.label, e.weight];
  const tail = [e.sourceId, e.targetId, e.label];
  if (!withChunks) {
    return { sql: `INSERT INTO knowledge_graph_edges (source_id, target_id, relation, weight)
      SELECT CAST(? AS INTEGER), CAST(? AS INTEGER), CAST(? AS TEXT), CAST(? AS REAL) ${EXISTS}`, params: [...head, ...tail] };
  }
  return { sql: `INSERT INTO knowledge_graph_edges (source_id, target_id, relation, weight, source_chunk_id, target_chunk_id)
      SELECT CAST(? AS INTEGER), CAST(? AS INTEGER), CAST(? AS TEXT), CAST(? AS REAL), CAST(? AS INTEGER), CAST(? AS INTEGER) ${EXISTS}`,
  params: [...head, e.sourceChunkId ?? null, e.targetChunkId ?? null, ...tail] };
}
/**
 * Insert the edges that are not present yet (self edges skipped). Errors propagate (no swallow).
 * @returns number of rows actually inserted.
 */
export async function insertEdgesIfAbsent(db: DatabaseAdapter, edges: readonly IngestGraphEdge[]): Promise<number> {
  if (edges.length === 0) return 0;
  const withChunks = await hasChunkColumns(db);
  let inserted = 0;
  for (const e of edges) {
    if (e.sourceId === e.targetId) continue;
    const { sql, params } = buildInsert(e, withChunks);
    inserted += (await db.runAsync(sql, params)).changes ?? 0;
  }
  return inserted;
}
