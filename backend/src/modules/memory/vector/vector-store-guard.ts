/**
 * The model-space guard of the raw-row writer — SA4E-467 (M5, RE-A-2).
 *
 * `KbVectorStore.upsert()` is a PUBLIC write path: it accepts a caller-supplied
 * provenance row and writes it verbatim. Without the guard it could persist a
 * second ONNX space into the corpus (R-14) ⇒ every distance becomes
 * meaningless (AC-A.7).
 *
 * The guard lives in its own module so the store keeps ONE responsibility
 * (the persistence) and the guard keeps ONE (the refusal).
 */
import type { Logger } from 'pino';
import type { DatabaseAdapter } from '../../../database/adapters/DatabaseAdapter.js';
import {
  guardAggregatedModelSpace,
  KbVectorModelMismatchError,
} from './model-space-guard.js';
import type { KnowledgeVectorRow } from './models.js';

/**
 * M5 (RE-A-2) — the model-space guard of the raw-row writer.
 *
 * The guard runs BEFORE the first write ⇒ a mismatch means ZERO write
 * (`KB_VECTOR_MODEL_MISMATCH`). A row that does NOT enter the pgvector
 * space (no `embedding` literal, or a non-PostgreSQL engine) is not
 * checked — it lives in no space and cannot create one.
 */
export async function assertUpsertModelSpace(
  db: DatabaseAdapter,
  isPostgres: boolean,
  row: KnowledgeVectorRow,
  logger: Logger,
): Promise<void> {
  const target = row.model;
  if (!target || !isPostgres) return;
  if (row.embeddingLiteral === null || row.embeddingLiteral === undefined) return;
  const guard = await guardAggregatedModelSpace(db, target);
  if (guard.ok) return;
  logger.warn(
    { entryId: row.entryId, model: target, corpusModels: guard.corpusModels,
      code: guard.code, component: 'KbVectorStore' },
    'The embedding model does not match the searchable corpus — the write is refused (KB_VECTOR_MODEL_MISMATCH)',
  );
  throw new KbVectorModelMismatchError(
    guard.reason ?? 'the model does not match the corpus space',
    { targetModel: target, corpusModels: guard.corpusModels },
  );
}
