/**
 * SA4E-467 / SA4E-479 — the RE-A-2 model-space guard of every embedding write path, wired to a
 * raw pg client (moved from scripts/kb-vector-store/lib/guard/model-space.mjs).
 * The decision itself stays pure in vector/model-space-guard.ts.
 */
import { checkModelSpace, readCorpusModels } from '../../../../vector/model-space-guard.js';
import type { PgQueryClient } from '../../models/ExecutorContract.js';
import { RefusalError } from './vector-errors.js';

/** Minimal logger surface used by the vector executors (pino-compatible). */
export interface VectorLogger {
  warn(obj: unknown, msg?: string): void;
  error(obj: unknown, msg?: string): void;
  info?(obj: unknown, msg?: string): void;
}

/** The pg client as a `ModelSpaceReader`. */
function asReader(client: PgQueryClient) {
  return { allAsync: async (sql: string) => (await client.query(sql)).rows };
}

/** The distinct models of the SEARCHABLE corpus. */
export async function readCorpusModelsOf(client: PgQueryClient) {
  return readCorpusModels(asReader(client) as never);
}

/** B2: refuse an embedding write into a second vector space (KB_VECTOR_MODEL_MISMATCH, ZERO writes). */
export async function assertModelSpace(client: PgQueryClient, activeModel: string, logger?: VectorLogger) {
  const corpusModels = await readCorpusModelsOf(client);
  const guard = checkModelSpace({ corpusModels, activeModel });
  if (guard.ok) return guard;
  logger?.error({ code: guard.code, targetModel: guard.activeModel, corpusModels: guard.corpusModels },
    'the model-space guard refused the embedding write (KB_VECTOR_MODEL_MISMATCH)');
  throw new RefusalError(guard.code ?? 'KB_VECTOR_MODEL_MISMATCH', guard.reason ?? 'model mismatch', {
    targetModel: guard.activeModel, corpusModels: guard.corpusModels,
  });
}
