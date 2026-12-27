/**
 * ChunkPublisher — the persistence of the governed chunk ingest (TDD §6.2).
 *
 * The chunk rows, the vectors and the audit rows are ONE transaction: a
 * failing write rolls the whole set back — a partial chunk set is impossible.
 *
 * The CHUNK hold keeps the chunk row (`quarantine_state = 'quarantined'`, the
 * masked body) and writes ZERO vectors: the row is never deleted, it is only
 * unpublished.
 */
import type { DatabaseAdapter } from '../../../database/adapters/DatabaseAdapter.js';
import { GovernedAuditWriter } from '../security/GovernedAuditWriter.js';
import { insertHoldRow } from '../security/QuarantineService.js';
import type { ChunkGuardResult } from '../vector/chunk/ChunkModelSpaceGuard.js';
import {
  ChunkVectorWriter,
  type ChunkEmbedding,
} from '../vector/chunk/ChunkVectorWriter.js';
import { deleteChunksForEntry, insertChunkRows } from './chunk-persistence.js';
import type { ChunkDraft } from './ChunkMetadata.js';
import type { GovernedChunkIngestInput, GovernedIngestResult } from './chunk-types.js';

export class ChunkPublisher {
  constructor(
    private readonly db: DatabaseAdapter,
    private readonly audit: GovernedAuditWriter,
    private readonly vectors: ChunkVectorWriter,
  ) {}

  /** The chunk rows + the vectors — ONE transaction. */
  async publishVectors(
    input: GovernedChunkIngestInput, drafts: ChunkDraft[], embeddings: ChunkEmbedding[],
  ): Promise<GovernedIngestResult> {
    return this.db.transactionAsync(async () => {
      await deleteChunksForEntry(this.db, input.entryId); // idempotent re-ingest (same transaction)
      const ids = await insertChunkRows(this.db, drafts, input.entryId, 'none');
      // BR-W2-16 (TDD §5.8.1): the stamp rides the SAME trusted input as the
      // chunk rows — `input.projectId` is the ScopeContext value, one
      // transaction with `insertChunkRows` (consistent by construction).
      const rows = drafts.map((draft, index) => ({
        chunkId: ids[index], embedding: embeddings[index], contentHash: draft.metadata.contentHash,
        projectId: input.projectId,
      }));
      const written = await this.vectors.writeBatch(rows, input.actor);
      return {
        entryId: input.entryId, chunksCreated: ids.length, vectorsWritten: written,
        chunksQuarantined: 0, held: false, skipped: null,
      };
    });
  }

  /** The chunk rows + the holds — ONE transaction, ZERO vectors. */
  async publishQuarantined(
    input: GovernedChunkIngestInput, drafts: ChunkDraft[], verdict: ChunkGuardResult,
  ): Promise<GovernedIngestResult> {
    return this.db.transactionAsync(async () => {
      await deleteChunksForEntry(this.db, input.entryId); // idempotent re-ingest (same transaction)
      const ids = await insertChunkRows(this.db, drafts, input.entryId, 'quarantined');
      await this.holdChunks(input, drafts, ids, verdict);
      return {
        entryId: input.entryId, chunksCreated: ids.length, vectorsWritten: 0,
        chunksQuarantined: ids.length, held: false, skipped: verdict.code,
      };
    });
  }

  /** The hold of every chunk — the quarantine row + its audit row. */
  private async holdChunks(
    input: GovernedChunkIngestInput, drafts: ChunkDraft[], ids: number[], verdict: ChunkGuardResult,
  ): Promise<void> {
    const reasonCode = verdict.code ?? 'KB_CHUNK_MODEL_MISMATCH';
    for (const [index, draft] of drafts.entries()) {
      await insertHoldRow(this.db, {
        entryId: input.entryId, chunkId: ids[index], projectId: input.projectId,
        scope: input.scope, state: 'quarantined', reasonCode,
        reasonDetail: verdict.reason ?? 'the model space does not match',
        trustTier: draft.metadata.trustTier, actor: input.actor,
      });
      await this.audit.write({
        operation: 'QUARANTINE', projectId: input.projectId, scope: input.scope,
        entryId: input.entryId, chunkId: ids[index], actor: input.actor,
        details: { reason_code: reasonCode, state: 'quarantined' },
      });
    }
  }
}
