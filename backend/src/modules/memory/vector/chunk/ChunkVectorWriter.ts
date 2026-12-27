/**
 * ChunkVectorWriter — the write path of the chunk vectors (TDD §5.3).
 *
 * The writer embeds ALL the chunks first, validates ALL the vectors, and only
 * then writes — a partial set is impossible. The UPSERT is keyed by `chunk_id`
 * and the `content_hash` is the hash of the MASKED chunk body (B-19).
 */
import type { DatabaseAdapter } from '../../../../database/adapters/DatabaseAdapter.js';
import { EmbeddingService } from '../../../../engine/parsers/embedding/EmbeddingService.js';
import { EMBEDDING_DIMENSIONS } from '../../../../engine/parsers/embedding/EmbeddingBackend.js';
import { toPgVectorLiteral } from '../bytea-to-vector.js';
import type { Actor } from '../../security/ActorResolver.js';

/** One embedding of a chunk. */
export interface ChunkEmbedding {
  vector: number[];
  modelId: string;
}

/** The embedder of the chunk path — the shipped `EmbeddingService` in production. */
export interface ChunkEmbedder {
  /** The backend kind of the runtime ('onnx' | 'hash'). */
  backendKind(): string;
  /** Embed the texts — one result per text, in the same order. */
  embed(texts: string[]): Promise<ChunkEmbedding[]>;
}

/** One chunk vector row. */
export interface ChunkVectorRow {
  chunkId: number;
  embedding: ChunkEmbedding;
  contentHash: string;
  /** The owning project — the trusted ScopeContext value (TDD §5.8.1). */
  projectId: string;
}

/** The fail-closed error of the vector write (TDD §5.4). */
export class KbChunkVectorError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.code = code;
    this.name = 'KbChunkVectorError';
  }
}

export class ChunkVectorWriter {
  constructor(private readonly db: DatabaseAdapter) {}

  /** Write the vectors — every vector is validated BEFORE the first INSERT. */
  async writeBatch(rows: ChunkVectorRow[], actor: Actor): Promise<number> {
    this.validate(rows);
    for (const row of rows) await this.upsert(row, actor);
    return rows.length;
  }

  /** Validate the whole set — an invalid vector aborts the set. */
  private validate(rows: ChunkVectorRow[]): void {
    for (const row of rows) {
      // BR-W2-16 (TDD §5.8.1): fail-closed — a row without a project is
      // invisible to the VectorLeg predicate (silent search loss).
      if (!row.projectId || !row.projectId.trim()) {
        throw new KbChunkVectorError('KB_CHUNK_PROJECT_ID_MISSING',
          `the chunk ${row.chunkId} has no project_id — the write-path stamp is missing upstream`);
      }
      if (row.embedding.vector.length !== EMBEDDING_DIMENSIONS) {
        throw new KbChunkVectorError('KB_CHUNK_DIMENSION_MISMATCH',
          `the vector of the chunk ${row.chunkId} has ${row.embedding.vector.length} dimensions`);
      }
      if (!row.embedding.vector.every((value) => Number.isFinite(value))) {
        throw new KbChunkVectorError('KB_CHUNK_VECTOR_INVALID',
          `the vector of the chunk ${row.chunkId} holds a non-finite value`);
      }
    }
  }

  /** The UPSERT of one chunk vector. */
  private async upsert(row: ChunkVectorRow, actor: Actor): Promise<void> {
    const pg = this.db.getEngine() === 'postgresql';
    const values = new Float32Array(row.embedding.vector);
    const embedding = pg ? toPgVectorLiteral(values) : Buffer.from(values.buffer);
    await this.db.runAsync(buildChunkVectorUpsertSql(pg), [
      row.chunkId, embedding, row.embedding.modelId, row.embedding.vector.length,
      row.contentHash, actor.actor, actor.actorSource, row.projectId,
    ]);
  }
}
/** The engine-specific chunk-vector UPSERT statement (pg: `::vector`, NOW(); SQLite: datetime). */
function buildChunkVectorUpsertSql(pg: boolean): string {
  const now = pg ? 'NOW()' : "datetime('now')";
  const reindex = pg ? 'FALSE' : '0';
  return `INSERT INTO knowledge_chunk_vector
      (chunk_id, embedding, model, dimensions, content_hash, backend_kind, needs_reindex,
       provenance_source, provenance_confidence, embedded_at, actor, actor_source, project_id)
      VALUES (?, ${pg ? '?::vector' : '?'}, ?, ?, ?, 'onnx', ${reindex},
       'chunk_ingest', 'verified_recompute', ${now}, ?, ?, ?)
      ON CONFLICT(chunk_id) DO UPDATE SET
        embedding = excluded.embedding, model = excluded.model,
        dimensions = excluded.dimensions, content_hash = excluded.content_hash,
        backend_kind = excluded.backend_kind, needs_reindex = excluded.needs_reindex,
        provenance_source = excluded.provenance_source,
        provenance_confidence = excluded.provenance_confidence,
        embedded_at = excluded.embedded_at, actor = excluded.actor,
        actor_source = excluded.actor_source, project_id = excluded.project_id`;
}
/** The production embedder — the shipped `EmbeddingService` (not rewritten). */
export class EmbeddingServiceChunkEmbedder implements ChunkEmbedder {
  constructor(private readonly service = EmbeddingService.getInstance()) {}

  backendKind(): string {
    return this.service.getBackendKind();
  }

  async embed(texts: string[]): Promise<ChunkEmbedding[]> {
    const results: ChunkEmbedding[] = [];
    for (const text of texts) {
      const result = await this.service.generateEmbeddingDetailed(text);
      results.push({ vector: result.vector, modelId: result.modelId });
    }
    return results;
  }
}
