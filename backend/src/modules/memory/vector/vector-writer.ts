/**
 * Live embedding writer — SA4E-467 (TDD §4.6.2, §11.2 D-3).
 *
 * The SINGLE writer of `knowledge_vectors` for live embeddings. It writes:
 *   - the cross-engine bytea/BLOB `vector` (always)
 *   - the pgvector `embedding` literal (PostgreSQL only, 384 dims, ONNX space)
 *   - the provenance columns (model / dimensions / content_hash / backend_kind /
 *     needs_reindex / provenance_source / provenance_confidence)
 *
 * Two rules are enforced here (TDD §4.6.2):
 *   1. a vector from the hash backend is NOT comparable with the ONNX space ⇒
 *      it is stored with `embedding = NULL` + `needs_reindex = true`;
 *   2. a dimension other than 384 is NOT storable in `vector(384)` ⇒ the same
 *      quarantine applies and the mismatch is logged (AC-A.7).
 */

import type { Logger } from 'pino';
import type { DatabaseEngine } from '../../../database/adapters/DatabaseAdapter.js';
import { EMBEDDING_DIMENSIONS, toPgVectorLiteral } from './bytea-to-vector.js';
import { contentHash, HASH_BACKEND_MODEL } from './provenance.js';
import type { VectorBackendKind, VectorProvenanceConfidence, VectorProvenanceSource } from './models.js';

/**
 * The minimal SQL surface the writer needs — the structural subset of
 * `DatabaseAdapter`, so the CLI drain can reuse the SAME write path over a
 * raw `pg` client (one implementation, no drift).
 */
export interface VectorSqlRunner {
  getEngine(): DatabaseEngine;
  runAsync(sql: string, params?: unknown[]): Promise<unknown>;
  allAsync<T = unknown>(sql: string, params?: unknown[]): Promise<T[]>;
}

/** The arguments of one live-embedding write. */
export interface LiveEmbeddingWrite {
  readonly entryId: number;
  readonly vector: number[];
  readonly modelId: string;
  /** The embedding text (recipe A) — the source of the `content_hash`. */
  readonly text: string;
  /** The `knowledge_entries.source` of the entry (provenance column). */
  readonly source?: string | null;
  /** Override the provenance source (the re-embed pass → `onnx_reembed`). */
  readonly provenanceSource?: VectorProvenanceSource;
  /** Override the provenance confidence (the re-embed → `verified_recompute`). */
  readonly provenanceConfidence?: 'measured' | 'verified_recompute';
}

/** The per-runner cache of the `embedding` column probe. */
const embeddingColumnProbe = new WeakMap<object, Promise<boolean>>();

/** true when the `knowledge_vectors.embedding` (pgvector) column exists. */
export async function hasPgVectorColumn(db: VectorSqlRunner): Promise<boolean> {
  if (db.getEngine() !== 'postgresql') return false;
  const cached = embeddingColumnProbe.get(db);
  if (cached) return cached;
  const probe = db.allAsync<{ column_name: string }>(
    `SELECT column_name FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'knowledge_vectors'
        AND column_name = 'embedding'`,
  ).then((rows) => rows.length > 0).catch(() => false);
  embeddingColumnProbe.set(db, probe);
  return probe;
}

/** Reset the probe cache (the tests change the schema under the same runner). */
export function resetEmbeddingColumnProbe(db?: object): void {
  if (!db) return;
  embeddingColumnProbe.delete(db);
}

/** The provenance of one live embedding write (TDD §4.6.3). */
export interface LiveProvenance {
  backendKind: VectorBackendKind;
  model: string;
  dimensions: number;
  needsReindex: boolean;
  provenanceSource: VectorProvenanceSource;
  provenanceConfidence: VectorProvenanceConfidence;
  contentHash: string;
}

/** Derive the provenance of a live embedding write (TDD §4.6.3). */
export function deriveLiveProvenance(write: LiveEmbeddingWrite): LiveProvenance {
  const isHash = write.modelId === HASH_BACKEND_MODEL;
  const dimensions = write.vector.length;
  const storable = !isHash && dimensions === EMBEDDING_DIMENSIONS;
  return {
    backendKind: isHash ? 'hash' : 'onnx',
    model: write.modelId,
    dimensions,
    needsReindex: !storable,
    provenanceSource: write.provenanceSource ?? (isHash ? 'live_hash' : 'live_onnx'),
    provenanceConfidence: write.provenanceConfidence ?? 'measured',
    contentHash: contentHash(write.text ?? ''),
  };
}

/**
 * Persist one live embedding into `knowledge_vectors`.
 *
 * The UPSERT targets `(entry_id)` — the UNIQUE index `idx_kv_entry_uidx`
 * (TDD §4.3 step 4) is REQUIRED for `ON CONFLICT (entry_id)` to work on
 * PostgreSQL (the D-2 ordering constraint).
 */
export async function persistLiveEmbedding(
  db: VectorSqlRunner,
  logger: Logger,
  write: LiveEmbeddingWrite,
): Promise<void> {
  const provenance = deriveLiveProvenance(write);
  const buf = Buffer.from(new Float32Array(write.vector).buffer);
  const pgVector = provenance.needsReindex
    ? null
    : toPgVectorLiteral(new Float32Array(write.vector));
  const withPgVector = pgVector !== null && (await hasPgVectorColumn(db));

  if (provenance.needsReindex) {
    logger.warn(
      { entryId: write.entryId, backendKind: provenance.backendKind, model: write.modelId,
        dimensions: provenance.dimensions, component: 'KbVectorWriter' },
      'Embedding is not comparable with the active ONNX space — stored without the pgvector column and flagged needs_reindex',
    );
  }

  const columns = ['entry_id', 'vector', 'model', 'dimensions', 'content_hash', 'source',
    'backend_kind', 'needs_reindex', 'provenance_source', 'provenance_confidence', 'embedded_at'];
  const params: unknown[] = [write.entryId, buf, provenance.model, provenance.dimensions,
    provenance.contentHash, write.source ?? null, provenance.backendKind, provenance.needsReindex,
    provenance.provenanceSource, provenance.provenanceConfidence];
  if (withPgVector) {
    columns.splice(2, 0, 'embedding');
    params.splice(2, 0, pgVector);
  }
  const now = db.getEngine() === 'sqlite' ? "datetime('now')" : 'NOW()';
  // The `embedded_at` value is generated by the DB (one placeholder less).
  const valueExprs = columns.map((col) => (col === 'embedded_at' ? now : '?')).join(', ');
  const updates = columns
    .filter((col) => col !== 'entry_id')
    .map((col) => `${col} = excluded.${col}`)
    .join(', ');
  await db.runAsync(
    `INSERT INTO knowledge_vectors (${columns.join(', ')})
     VALUES (${valueExprs})
     ON CONFLICT(entry_id) DO UPDATE SET ${updates}`,
    params,
  );
}
