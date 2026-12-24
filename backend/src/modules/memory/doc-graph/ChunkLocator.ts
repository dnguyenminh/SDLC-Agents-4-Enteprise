/**
 * SA4E-471 AC-E.6 — attaches chunk ids to extracted edges: the chunk of the source / target entry
 * whose body contains the matched evidence text (chunks come from SA4E-460). A store without the
 * chunk table (pre-migration) yields null chunk ids; any other database error propagates.
 */
import type { DatabaseAdapter } from '../../../database/adapters/DatabaseAdapter.js';
import { isMissingTableError } from '../../../database/errors/missing-relation.js';
import type { IngestGraphEdge } from '../engine/models/EdgeTypes.js';
interface ChunkRow { id: number; entry_id: number; body: string }
/** Chunks per entry (chunk_index order); empty map when the chunk table does not exist. */
async function loadChunks(db: DatabaseAdapter, entryIds: readonly number[]): Promise<Map<number, ChunkRow[]>> {
  const byEntry = new Map<number, ChunkRow[]>();
  if (entryIds.length === 0) return byEntry;
  try {
    const rows = await db.allAsync<ChunkRow>(
      `SELECT id, entry_id, body FROM knowledge_chunk WHERE entry_id IN (${entryIds.map(() => '?').join(',')}) ORDER BY entry_id, chunk_index`,
      [...entryIds],
    );
    for (const r of rows) byEntry.set(r.entry_id, [...(byEntry.get(r.entry_id) ?? []), r]);
  } catch (err) {
    if (!isMissingTableError(err)) throw err;
  }
  return byEntry;
}
/** The first chunk of the entry containing the evidence, or null. */
function findChunk(chunks: ChunkRow[] | undefined, evidence: string | undefined): number | null {
  if (!chunks || !evidence) return null;
  return chunks.find((c) => c.body.includes(evidence))?.id ?? null;
}
/** Return the edges with source/target chunk ids filled in (best effort, null when not locatable). */
export async function attachChunkIds(db: DatabaseAdapter, edges: readonly IngestGraphEdge[]): Promise<IngestGraphEdge[]> {
  const ids = [...new Set(edges.flatMap((e) => [e.sourceId, e.targetId]))];
  const chunks = await loadChunks(db, ids);
  return edges.map((e) => ({
    ...e,
    sourceChunkId: findChunk(chunks.get(e.sourceId), e.evidence),
    targetChunkId: findChunk(chunks.get(e.targetId), e.evidence),
  }));
}
