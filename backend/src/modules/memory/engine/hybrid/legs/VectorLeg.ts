/**
 * VectorLeg — IC-42 (AC2.1/AC2.2/AC2.10, TDD §5.1.2).
 *
 * Exact cosine over the Wave 1 chunk vectors (`knowledge_chunk_vector`),
 * brute-force MVP (BR-W2-13 — O(n) accepted; ANN/HNSW is a future
 * optimization, OUT OF SCOPE O1). The project predicate is MANDATORY and
 * fail-closed: `WHERE kcv.project_id = ?` (column from migration 020) with a
 * `1=0`-style refusal (empty result + warn) when the project is missing —
 * the leg NEVER reads unfiltered (S-1, IC-01/IC-02).
 *
 * A corrupt stored vector is skipped WITH a warn log (pattern
 * `snapshot-retrieval.ts:122-127`) — never truncated into a wrong score.
 * The dimension double-defense: `cosineSimilarity` throws
 * EMBEDDING_DIMENSION_MISMATCH; the QueryEmbedGuard already rejected before
 * the leg runs (TDD §5.1.2 point 3).
 */
import pino from 'pino';
import type { DatabaseAdapter } from '../../../../../database/adapters/DatabaseAdapter.js';
import { cosineSimilarity } from '../../../../../engine/retrieval/retrieval-types.js';
import { DEFAULT_ACTIVE_MODEL } from '../../../vector/provenance.js';
import { EMBEDDING_DIMENSIONS } from '../../../vector/bytea-to-vector.js';
import type { LegResult } from '../types.js';
import {
  EXPECTED_VECTOR_BYTES, hasExpectedSize, queryToBuffer, toVectorBuffer,
} from './vector-decode.js';

const logger = pino({ name: 'hybrid-vector-leg' });

/** One candidate row of the exact-scan query. */
interface ChunkVectorRow {
  chunk_id: number;
  entry_id: number;
  embedding: unknown;
}

/** The scored best chunk of one entry. */
interface BestChunk { entryId: number; chunkId: number; similarity: number }

export class VectorLeg {
  constructor(private readonly db: DatabaseAdapter) {}

  /**
   * Rank the project's chunk vectors by cosine similarity to the query.
   * @param queryVector the guarded 384-dim query embedding (number[]).
   * @param projectId the authenticated project — REQUIRED (fail-closed).
   * @param limit overfetch size (the service multiplies by OVERFETCH).
   * @returns the leg result — ranked ENTRY ids (fusion key), similarities and the best chunk per entry.
   */
  async search(queryVector: readonly number[], projectId: string, limit: number): Promise<LegResult> {
    if (!projectId) {
      // Fail-closed (IsolationLayer pattern): no project => no vectors.
      logger.warn('VectorLeg called without projectId — refusing (fail-closed)');
      return { leg: 'vector', rankedEntryIds: [] };
    }
    const rows = await this.db.allAsync<ChunkVectorRow>(
      `SELECT kcv.chunk_id, kc.entry_id, kcv.embedding
         FROM knowledge_chunk_vector kcv
         JOIN knowledge_chunk kc ON kc.id = kcv.chunk_id
        WHERE kcv.project_id = ?
          AND NOT kcv.needs_reindex
          AND kcv.dimensions = ?
          AND kcv.model = ?`,
      [projectId, EMBEDDING_DIMENSIONS, DEFAULT_ACTIVE_MODEL],
    );
    const skippedVectors = await this.countForeignSpaceVectors(projectId);
    const best = this.bestPerEntry(this.scoreRows(rows, queryToBuffer(queryVector), projectId));
    const sliced = best.slice(0, limit);
    return {
      leg: 'vector', rankedEntryIds: sliced.map((s) => s.entryId), skippedVectors,
      similarities: new Map(sliced.map((s) => [s.entryId, s.similarity])),
      bestChunks: new Map(sliced.map((s) => [s.entryId, s.chunkId])),
    };
  }

  /** One entry = its BEST chunk; the list is ordered by similarity (entry id breaks ties). */
  private bestPerEntry(scored: readonly BestChunk[]): BestChunk[] {
    const byEntry = new Map<number, BestChunk>();
    for (const row of scored) {
      const current = byEntry.get(row.entryId);
      if (!current || row.similarity > current.similarity) byEntry.set(row.entryId, row);
    }
    return [...byEntry.values()].sort((a, b) => b.similarity - a.similarity || a.entryId - b.entryId);
  }

  /**
   * The stored vectors of the project that live in ANOTHER model space (wrong
   * model or dimension). They are never scored (a cross-space cosine is
   * meaningless) — but the skip is EXPLICIT: a warn with the count, and the
   * count rides on the leg result.
   */
  private async countForeignSpaceVectors(projectId: string): Promise<number> {
    const row = await this.db.getAsync<{ n: number | string }>(
      `SELECT COUNT(*) AS n FROM knowledge_chunk_vector kcv
        WHERE kcv.project_id = ? AND NOT kcv.needs_reindex
          AND (kcv.dimensions <> ? OR kcv.model <> ?)`,
      [projectId, EMBEDDING_DIMENSIONS, DEFAULT_ACTIVE_MODEL],
    );
    const skipped = Number(row?.n ?? 0);
    if (skipped > 0) {
      logger.warn(
        { projectId, skipped, expectedModel: DEFAULT_ACTIVE_MODEL, expectedDimensions: EMBEDDING_DIMENSIONS },
        '[hybrid-vector-leg] skipping vectors of another model/dimension (reindex required)',
      );
    }
    return skipped;
  }

  /** Score every decodable row — corrupt vectors are skipped WITH a log. */
  private scoreRows(rows: readonly ChunkVectorRow[], queryBuffer: Buffer, projectId: string): BestChunk[] {
    const scored: BestChunk[] = [];
    for (const row of rows) {
      const buffer = toVectorBuffer(row.embedding);
      const bytes = buffer ? buffer.byteLength : null;
      if (!buffer || !hasExpectedSize(buffer)) {
        logger.warn(
          { chunkId: row.chunk_id, projectId, bytes, expectedBytes: EXPECTED_VECTOR_BYTES },
          '[hybrid-vector-leg] skipping embedding with unexpected size',
        );
        continue;
      }
      // Double-defense: cosineSimilarity throws on a dimension mismatch.
      scored.push({ entryId: row.entry_id, chunkId: row.chunk_id, similarity: cosineSimilarity(queryBuffer, buffer) });
    }
    return scored;
  }
}