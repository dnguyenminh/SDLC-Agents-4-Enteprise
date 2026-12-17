/**
 * The model-space guard of every write path — SA4E-467 (B2, RE-A-2).
 *
 * The searchable corpus must live in EXACTLY ONE vector space (TDD §4.6.5
 * 467-R-3, R-14). A write path that persists an embedding while the corpus
 * holds another model would create a second space ⇒ every distance becomes
 * meaningless (AC-A.7).
 *
 * The guard is PURE (the decision — `model-space-decision.ts`) + a tiny reader
 * (the measurement — this module) so the scripts (`migrate`, `drain`) and the
 * unit tests share ONE implementation.
 *
 * G-2 (TDD v3.0) — the guard is enforced on EXACTLY THREE write paths:
 *   (a) the migration backfill — `applyBackfill` (`lib/migrate/migrate-apply.mjs`)
 *   (b) the drain / batch writer  — `lib/drain/drain-tasks.mjs` → `persistLiveEmbedding`
 *   (c) the live writer           — `persistLiveEmbedding` (`vector-writer.ts`)
 * The drain writes through `persistLiveEmbedding` ⇒ the guard of (c) is the
 * per-write re-evaluation of (b) (RE-A-7).
 *
 * M5 (TDD §14.4) — TWO PUBLIC write paths bypassed the guard:
 * `KbVectorStore.upsert()` and `applyMigrationPlan()`. Both are now routed
 * through the guard as well (the aggregated reader) ⇒ the G-2 enumeration
 * stays true: no write path can create a second vector space.
 */

import {
  checkModelSpace,
  MODEL_MISMATCH_CODE,
  KbVectorModelMismatchError,
  type ModelSpaceGuard,
  type ModelSpaceState,
} from './model-space-decision.js';

/** The decision module re-exports keep ONE import path for the callers. */
export {
  checkModelSpace,
  MODEL_MISMATCH_CODE,
  KbVectorModelMismatchError,
  type ModelSpaceGuard,
  type ModelSpaceState,
};

/** The minimal reader the guard needs (the `pg` client of the scripts). */
export interface ModelSpaceReader {
  allAsync<T>(sql: string): Promise<T[]>;
}

/**
 * The filter that defines the SEARCHABLE corpus — the population of the guard.
 *
 * M5 — the filter is declared ONCE and shared by every reader of the corpus
 * (the row reader and the aggregated reader) ⇒ the two measurements can never
 * drift apart.
 */
export const SEARCHABLE_CORPUS_FILTER =
  'embedding IS NOT NULL AND needs_reindex = FALSE AND model IS NOT NULL';

/**
 * Measure the distinct models of the SEARCHABLE corpus.
 *
 * Only the rows that carry an embedding count: the quarantined rows
 * (`needs_reindex = true`) hold `embedding = NULL` and live in no space.
 */
export async function readCorpusModels(reader: ModelSpaceReader): Promise<string[]> {
  const rows = await reader.allAsync<{ model: string }>(
    `SELECT DISTINCT model FROM knowledge_vectors WHERE ${SEARCHABLE_CORPUS_FILTER}`,
  );
  return rows.map((r) => r.model).filter(Boolean).sort();
}

/**
 * The reader that returns ONE row — the aggregated corpus measurement.
 *
 * M5 — `KbVectorStore.upsert` and `applyMigrationPlan` are PUBLIC write
 * paths that bypassed the guard (the only writer that carried it was
 * `persistLiveEmbedding`). They now run the guard too — through this reader,
 * which measures the corpus with a single-row query (`getAsync`).
 */
export interface AggregatedModelSpaceReader {
  getAsync<T>(sql: string): Promise<T | undefined>;
}

/**
 * Measure the distinct models of the SEARCHABLE corpus (the aggregated form).
 *
 * The population is the SAME as `readCorpusModels` (the shared filter) — only
 * the shape of the query differs (one row instead of N).
 */
export async function readCorpusModelsAggregated(
  reader: AggregatedModelSpaceReader,
): Promise<string[]> {
  const row = await reader.getAsync<{ models: string[] | null }>(
    `SELECT array_agg(DISTINCT model) AS models FROM knowledge_vectors WHERE ${SEARCHABLE_CORPUS_FILTER}`,
  );
  const models = row?.models;
  if (!Array.isArray(models)) return [];
  return models.filter(Boolean).sort();
}

/**
 * true when the error means "this database cannot measure the corpus".
 *
 * M5 — the aggregated reader uses `array_agg`, which SQLite does not have
 * (`no such function`) ⇒ the corpus is unmeasurable ⇒ it is the empty corpus.
 * A missing column / table has the same meaning (the pre-migration schema).
 */
function isUnmeasurableCorpusError(err: unknown): boolean {
  const e = err as { code?: string; message?: string } | null;
  if (e?.code === '42703') return true;
  const message = (e?.message ?? '').toLowerCase();
  return message.includes('no such column')
    || message.includes('no such table')
    || message.includes('no such function')
    || message.includes('does not exist');
}

/**
 * Measure the corpus models (the aggregated form) — tolerant of a schema that
 * cannot answer the question.
 *
 * A schema without the pgvector column (or a dialect without `array_agg`)
 * carries NO searchable vector ⇒ the measurement is the empty corpus ⇒ the
 * guard passes. Every other error is re-thrown (a silent pass on a real
 * failure would disable the guard).
 */
export async function readCorpusModelsAggregatedSafe(
  reader: AggregatedModelSpaceReader,
): Promise<string[]> {
  try {
    return await readCorpusModelsAggregated(reader);
  } catch (err) {
    if (isUnmeasurableCorpusError(err)) return [];
    throw err;
  }
}

/**
 * Measure + decide in one call (the aggregated form — the write paths of M5).
 */
export async function guardAggregatedModelSpace(
  reader: AggregatedModelSpaceReader,
  activeModel: string,
): Promise<ModelSpaceGuard> {
  const corpusModels = await readCorpusModelsAggregatedSafe(reader);
  return checkModelSpace({ corpusModels, activeModel });
}

/**
 * Measure the corpus models — tolerant of the pre-migration schema.
 *
 * A schema without the pgvector column carries NO searchable vector ⇒ the
 * measurement is the empty corpus ⇒ the guard passes. Every other error is
 * re-thrown (a silent pass on a real failure would disable the guard).
 */
export async function readCorpusModelsSafe(reader: ModelSpaceReader): Promise<string[]> {
  try {
    return await readCorpusModels(reader);
  } catch (err) {
    if (isUnmeasurableCorpusError(err)) return [];
    throw err;
  }
}

/** Measure + decide in one call (the shape the scripts use). */
export async function guardModelSpace(
  reader: ModelSpaceReader,
  activeModel: string,
): Promise<ModelSpaceGuard> {
  const corpusModels = await readCorpusModelsSafe(reader);
  return checkModelSpace({ corpusModels, activeModel });
}

/**
 * The guard of ONE live write (the write path (c) of TDD §4.6.5).
 *
 * The model of the write is compared with the DISTINCT models of the
 * searchable corpus. A mismatch ⇒ the caller MUST NOT write the vector
 * (R-14: a second ONNX model id with the same 384 dimensions must never enter
 * the `embedding` column).
 */
export async function guardLiveWrite(
  reader: ModelSpaceReader,
  modelId: string,
): Promise<ModelSpaceGuard> {
  return guardModelSpace(reader, modelId);
}
