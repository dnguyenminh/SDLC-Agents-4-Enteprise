/**
 * Live embedding writer — SA4E-467 (TDD §4.6.2, §11.2 D-3).
 *
 * The SINGLE writer of `knowledge_vectors` for live embeddings. It writes:
 *   - the cross-engine bytea/BLOB `vector` (always)
 *   - the pgvector `embedding` literal (PostgreSQL only, 384 dims, ONNX space)
 *   - the provenance columns (model / dimensions / content_hash / backend_kind /
 *     needs_reindex / provenance_source / provenance_confidence)
 *
 * Three rules are enforced here (TDD §4.6.2 / §4.6.5 G-2):
 *   1. a vector from the hash backend is NOT comparable with the ONNX space ⇒
 *      it is stored with `embedding = NULL` + `needs_reindex = true`;
 *   2. a dimension other than 384 is NOT storable in `vector(384)` ⇒ the same
 *      quarantine applies and the mismatch is logged (AC-A.7);
 *   3. G-2 (c) — RE-A-2: the model of the write is compared with the DISTINCT
 *      models of the SEARCHABLE corpus BEFORE the first write ⇒ a mismatch
 *      means ZERO write (`KB_VECTOR_MODEL_MISMATCH` + `skipped.model_mismatch`
 *      + a `warn` log) — a vector of a second ONNX space must NEVER enter the
 *      corpus (R-14, Critical).
 */

import type { Logger } from 'pino';
import type { DatabaseEngine } from '../../../database/adapters/DatabaseAdapter.js';
import { EMBEDDING_DIMENSIONS, toPgVectorLiteral } from './bytea-to-vector.js';
import { vectorRuntimeMetrics } from './ann-circuit-breaker.js';
import {
  guardLiveWrite,
  KbVectorModelMismatchError,
} from './model-space-guard.js';
import { contentHash, DEFAULT_ACTIVE_MODEL, HASH_BACKEND_MODEL } from './provenance.js';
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
  // The probe is SCHEMA-scoped (`current_schema()`) — the search path of the
  // connection may point at a test / staging schema whose table carries the
  // column even when `public` does not (and the other way round).
  const probe = db.allAsync<{ column_name: string }>(
    `SELECT column_name FROM information_schema.columns
      WHERE table_schema = current_schema() AND table_name = 'knowledge_vectors'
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

/**
 * Derive the provenance of a live embedding write (TDD §4.6.3).
 *
 * G-2 (c) / W-4 (TDD v3.0): the quarantine is derived from EVERY model other
 * than the ACTIVE model — not only from the hash backend (a different ONNX
 * model id with the same 384 dimensions is NOT comparable ⇒ `needsReindex`).
 */
export function deriveLiveProvenance(
  write: LiveEmbeddingWrite,
  activeModel: string = DEFAULT_ACTIVE_MODEL,
): LiveProvenance {
  const isHash = write.modelId === HASH_BACKEND_MODEL;
  const dimensions = write.vector.length;
  const otherSpace = !isHash && write.modelId !== activeModel;
  const storable = !isHash && !otherSpace && dimensions === EMBEDDING_DIMENSIONS;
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
 *
 * G-2 (c) — the model-space guard runs BEFORE the first write: on a mismatch
 * the writer writes NOTHING (`skipped.model_mismatch` + a `warn` +
 * `KB_VECTOR_MODEL_MISMATCH`).
 */
export async function persistLiveEmbedding(
  db: VectorSqlRunner,
  logger: Logger,
  write: LiveEmbeddingWrite,
): Promise<void> {
  const guard = await guardLiveWrite(db, write.modelId);
  if (!guard.ok) {
    vectorRuntimeMetrics.recordSkipped('model_mismatch');
    logger.warn(
      { entryId: write.entryId, model: write.modelId, corpusModels: guard.corpusModels,
        code: guard.code, component: 'KbVectorWriter' },
      'The embedding model does not match the searchable corpus — the write is refused (KB_VECTOR_MODEL_MISMATCH)',
    );
    throw new KbVectorModelMismatchError(guard.reason ?? 'the model does not match the corpus space', {
      targetModel: write.modelId,
      corpusModels: guard.corpusModels,
    });
  }

  // The space this write joins: the guard verified that the model of the write
  // IS the corpus space (or the corpus is empty ⇒ the write establishes it) ⇒
  // the model rule never fires here; the hash + dimension rules still do.
  const spaceModel = guard.corpusModels[0] ?? write.modelId;
  const provenance = deriveLiveProvenance(write, spaceModel);
  const buf = Buffer.from(new Float32Array(write.vector).buffer);
  // P1 — the `embedding` column belongs to the statement whenever the SCHEMA
  // has it: a quarantined write must CLEAR the stale value of the row.
  const withPgVector = await hasPgVectorColumn(db);
  const pgVector = withPgVector && !provenance.needsReindex
    ? toPgVectorLiteral(new Float32Array(write.vector))
    : null;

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
  // The `embedded_at` value is generated by the DB (one placeholder less); the
  // `embedding` placeholder is cast explicitly (`?::vector`, the shape of
  // `vector-store-sql.ts`; a NULL parameter ⇒ `NULL::vector`).
  const valueExprs = columns.map((col) => {
    if (col === 'embedded_at') return now;
    return col === 'embedding' ? '?::vector' : '?';
  }).join(', ');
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
