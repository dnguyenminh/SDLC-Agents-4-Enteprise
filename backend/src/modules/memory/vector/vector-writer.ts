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
  type ModelSpaceGuard,
} from './model-space-guard.js';
import { contentHash, DEFAULT_ACTIVE_MODEL, HASH_BACKEND_MODEL } from './provenance.js';
import type { VectorBackendKind, VectorProvenanceConfidence, VectorProvenanceSource } from './models.js';
import { maskWriteText } from './masked-write.js';
import type { LiveEmbeddingWrite } from './masked-write.js';
import { buildVectorRow } from './vector-row.js';

export type { LiveEmbeddingWrite } from './masked-write.js';
export { hasPgVectorColumn, resetEmbeddingColumnProbe } from './vector-row.js';

/**
 * The minimal SQL surface the writer needs — the structural subset of
 * `DatabaseAdapter`, so the CLI drain can reuse the SAME write path over a
 * raw `pg` client (one implementation, no drift).
 */
/** The arguments of one live-embedding write. */
export interface VectorSqlRunner {
  getEngine(): DatabaseEngine;
  runAsync(sql: string, params?: unknown[]): Promise<unknown>;
  allAsync<T = unknown>(sql: string, params?: unknown[]): Promise<T[]>;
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
  // B-19 (TDD §7.2): the provenance hash is the hash of the MASKED text — a
  // raw secret never reaches `knowledge_vectors` (the hash surface).
  const maskedWrite = await maskWriteText(write);
  const guard = await guardLiveWrite(db, maskedWrite.modelId);
  if (!guard.ok) throwOnModelMismatch(logger, write, guard);
  // The space this write joins: the guard verified that the model of the write
  // IS the corpus space (or the corpus is empty ⇒ the write establishes it) ⇒
  // the model rule never fires here; the hash + dimension rules still do.
  const spaceModel = guard.corpusModels[0] ?? write.modelId;
  const provenance = deriveLiveProvenance(maskedWrite, spaceModel);
  warnOnQuarantine(logger, write, provenance);
  const row = await buildVectorRow(db, write, provenance);
  await db.runAsync(row.sql, row.params);
}

/** The model-space guard refused the write — NOTHING is written. */
function throwOnModelMismatch(
  logger: Logger, write: LiveEmbeddingWrite, guard: ModelSpaceGuard,
): never {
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

/** A quarantined write is stored WITHOUT the pgvector column and flagged. */
function warnOnQuarantine(
  logger: Logger, write: LiveEmbeddingWrite, provenance: LiveProvenance,
): void {
  if (!provenance.needsReindex) return;
  logger.warn(
    { entryId: write.entryId, backendKind: provenance.backendKind, model: write.modelId,
      dimensions: provenance.dimensions, component: 'KbVectorWriter' },
    'Embedding is not comparable with the active ONNX space — stored without the pgvector column and flagged needs_reindex',
  );
}

