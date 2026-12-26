/**
 * The row writes of the governed chunk ingest (TDD §5.3).
 *
 * Only the MASKED body of a chunk reaches the database (B-19). The row keeps
 * the attribution of the chunk (project, scope, actor, trust tier) and the
 * publication state (`quarantine_state`).
 */
import type { DatabaseAdapter } from '../../../database/adapters/DatabaseAdapter.js';
import type { ChunkDraft, ChunkQuarantineState } from './ChunkMetadata.js';

/** The columns of one chunk row — `ingested_at` is the clock of the database. */
const CHUNK_COLUMNS = `entry_id, source_file_path, page, heading_path, chunk_index, token_count,
  content_hash, type, tier, scope, project_id, ref_name, actor, actor_source, trust_tier,
  quarantine_state, masked, body`;

/**
 * Remove the chunks of an entry (vectors + holds + rows) — the idempotent re-ingest.
 * Runs INSIDE the publish transaction: the old set is replaced by the new one, or
 * (on any failure) the transaction rolls back and the old set stays. The FK cascade
 * is NOT relied on (SQLite needs the pragma) — every child is deleted explicitly.
 * @returns the number of chunk rows removed
 */
export async function deleteChunksForEntry(db: DatabaseAdapter, entryId: number): Promise<number> {
  const owned = '(SELECT id FROM knowledge_chunk WHERE entry_id = ?)';
  await db.runAsync(`DELETE FROM knowledge_chunk_vector WHERE chunk_id IN ${owned}`, [entryId]);
  await db.runAsync(`DELETE FROM knowledge_quarantine WHERE chunk_id IN ${owned}`, [entryId]);
  const result = await db.runAsync('DELETE FROM knowledge_chunk WHERE entry_id = ?', [entryId]);
  return Number(result.changes ?? 0);
}

/** Insert the chunk rows — the id of every chunk is returned. */
export async function insertChunkRows(
  db: DatabaseAdapter, drafts: ChunkDraft[], entryId: number, state: ChunkQuarantineState,
): Promise<number[]> {
  const ids: number[] = [];
  for (const draft of drafts) ids.push(await insertChunkRow(db, draft, entryId, state));
  return ids;
}

/** Insert ONE chunk row — the statement is chosen by the engine, never by a failed try. */
async function insertChunkRow(
  db: DatabaseAdapter, draft: ChunkDraft, entryId: number, state: ChunkQuarantineState,
): Promise<number> {
  const isPg = db.getEngine() === 'postgresql';
  const sql = `INSERT INTO knowledge_chunk (${CHUNK_COLUMNS})
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ${isPg ? 'TRUE' : '1'}, ?)`;
  const params = buildChunkParams(draft, entryId, state);
  if (isPg) {
    const row = await db.getAsync<{ id: number }>(`${sql} RETURNING id`, params);
    return Number(row?.id ?? 0);
  }
  const result = await db.runAsync(sql, params);
  return Number(result.lastInsertRowid ?? 0);
}

/** The bind parameters of one chunk row (same order as CHUNK_COLUMNS minus `masked`). */
function buildChunkParams(
  draft: ChunkDraft, entryId: number, state: ChunkQuarantineState,
): unknown[] {
  const metadata = draft.metadata;
  return [
    entryId, metadata.sourceFilePath, metadata.page, metadata.headingPath,
    metadata.chunkIndex, metadata.tokenCount, metadata.contentHash, metadata.type,
    metadata.tier, metadata.scope, metadata.projectId, metadata.refName ?? null, metadata.actor.actor,
    metadata.actor.actorSource, metadata.trustTier, state, draft.body,
  ];
}
