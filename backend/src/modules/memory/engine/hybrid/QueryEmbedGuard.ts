/**
 * QueryEmbedGuard — IC-41 (AC2.2, TDD §5.1.1).
 *
 * The query vector MUST come from the SAME model used at index time. A model
 * or dimension mismatch is fail-closed: refuse + structured log, NEVER return
 * a wrong similarity score. The hash fallback (`sin-hash-fallback`) is
 * REJECTED at query time — its vectors live in a different space than the
 * ONNX index vectors (EmbeddingService degrades to it on ONNX failure; a
 * silent re-embed with a different model is a violation, TC-18).
 */
import pino from 'pino';
import type { ScopeContext } from '../../models.js';
import { DEFAULT_ACTIVE_MODEL, HASH_BACKEND_MODEL } from '../../vector/provenance.js';
import { EMBEDDING_DIMENSIONS } from '../../vector/bytea-to-vector.js';

/** The guard verdict codes (TDD §5.4 error table). */
export const QUERY_EMBED_ERROR_CODES = {
  MODEL_MISMATCH: 'EMBEDDING_MODEL_MISMATCH',
  DIMENSION_MISMATCH: 'EMBEDDING_DIMENSION_MISMATCH',
} as const;

/** The embed result the guard consumes (EmbeddingService contract). */
export interface QueryEmbedding {
  readonly vector: readonly number[];
  readonly modelId: string;
}

/** The guard outcome — `ok` carries the validated vector. */
export type QueryEmbedGuardResult =
  | { readonly ok: true; readonly vector: readonly number[] }
  | { readonly ok: false; readonly code: string; readonly message: string };

/** The default pino logger — injectable for tests (B-22 log assertion). */
export type GuardLogger = { error: (fields: Record<string, unknown>, msg: string) => void };
const defaultLogger: GuardLogger = pino({ name: 'query-embed-guard' });

/**
 * Guard a query embedding against the index contract (model + dimension).
 * Every reject logs `QUERY_EMBED_GUARD_REJECT` at error level with
 * operation/reason/timestamp/actor/project_id (B-22 attribution).
 */
export function guardQueryEmbedding(
  embedding: QueryEmbedding, scopeCtx: ScopeContext, operation = 'HYBRID_SEARCH',
  logger: GuardLogger = defaultLogger,
): QueryEmbedGuardResult {
  if (embedding.modelId !== DEFAULT_ACTIVE_MODEL) {
    return reject(QUERY_EMBED_ERROR_CODES.MODEL_MISMATCH,
      `query embedding model '${embedding.modelId}' is not the index model '${DEFAULT_ACTIVE_MODEL}' (hash fallback '${HASH_BACKEND_MODEL}' is never comparable)`,
      scopeCtx, operation, logger);
  }
  if (embedding.vector.length !== EMBEDDING_DIMENSIONS) {
    return reject(QUERY_EMBED_ERROR_CODES.DIMENSION_MISMATCH,
      `query embedding has ${embedding.vector.length} dimensions, expected ${EMBEDDING_DIMENSIONS}`,
      scopeCtx, operation, logger);
  }
  return { ok: true, vector: embedding.vector };
}

/** The fail-closed reject — log + refuse (never a silent re-embed). */
function reject(
  code: string, reason: string, scopeCtx: ScopeContext, operation: string,
  logger: GuardLogger,
): QueryEmbedGuardResult {
  logger.error(
    {
      operation, reason, timestamp: new Date().toISOString(),
      actor: scopeCtx.userId ?? 'anonymous', project_id: scopeCtx.projectId ?? null,
      code,
    },
    'QUERY_EMBED_GUARD_REJECT',
  );
  return { ok: false, code, message: reason };
}
