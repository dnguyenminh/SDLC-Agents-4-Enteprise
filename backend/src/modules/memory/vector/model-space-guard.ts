/**
 * The model-space guard of every write path — SA4E-467 (B2, RE-A-2).
 *
 * The searchable corpus must live in EXACTLY ONE vector space (TDD §4.6.5
 * 467-R-3, R-14). A write path that persists an embedding while the corpus
 * holds another model would create a second space ⇒ every distance becomes
 * meaningless (AC-A.7).
 *
 * The guard is PURE (the decision) + a tiny reader (the measurement) so the
 * scripts (`migrate`, `drain`) and the unit tests share ONE implementation.
 *
 * G-2 (TDD v3.0) — the guard is enforced on EXACTLY THREE write paths:
 *   (a) the migration backfill — `applyBackfill` (`lib/migrate/migrate-apply.mjs`)
 *   (b) the drain / batch writer  — `lib/drain/drain-tasks.mjs` → `persistLiveEmbedding`
 *   (c) the live writer           — `persistLiveEmbedding` (`vector-writer.ts`)
 * The drain writes through `persistLiveEmbedding` ⇒ the guard of (c) is the
 * per-write re-evaluation of (b) (RE-A-7).
 */

/** The machine-readable abort code of the guard. */
export const MODEL_MISMATCH_CODE = 'KB_VECTOR_MODEL_MISMATCH';

/** The measured state of the corpus (the distinct models of the searchable rows). */
export interface ModelSpaceState {
  /** The distinct models of the rows that carry an embedding. */
  readonly corpusModels: readonly string[];
  /** The model id of the active ONNX backend (the space the write would use). */
  readonly activeModel: string;
}

/** The outcome of the guard. */
export interface ModelSpaceGuard {
  /** true ⇒ the write may continue. */
  readonly ok: boolean;
  /** The abort code (`null` when the guard passes). */
  readonly code: string | null;
  /** The human-readable reason (null when the guard passes). */
  readonly reason: string | null;
  /** The measured corpus models (the evidence). */
  readonly corpusModels: readonly string[];
  /** The model the write would use. */
  readonly activeModel: string;
}

/** The minimal reader the guard needs (the `pg` client of the scripts). */
export interface ModelSpaceReader {
  allAsync<T>(sql: string): Promise<T[]>;
}

/**
 * The error a write path raises when the guard refuses the write.
 *
 * The `code` is the machine-readable abort code (`KB_VECTOR_MODEL_MISMATCH`)
 * and the MESSAGE carries it too — the CLI report and the drain report store
 * the message, so a reader of the artefact sees the code without parsing JSON.
 */
export class KbVectorModelMismatchError extends Error {
  readonly code: string = MODEL_MISMATCH_CODE;

  constructor(
    readonly reason: string,
    readonly details: { targetModel: string; corpusModels: readonly string[] },
  ) {
    super(`${MODEL_MISMATCH_CODE}: ${reason}`);
    this.name = 'KbVectorModelMismatchError';
  }
}

/**
 * Check the corpus against the active model.
 *
 * - an EMPTY corpus ⇒ the guard passes (there is nothing to contradict);
 * - SEVERAL models ⇒ abort (the corpus is already mixed);
 * - a DIFFERENT model ⇒ abort (the write would create a second space).
 */
export function checkModelSpace(state: ModelSpaceState): ModelSpaceGuard {
  const models = [...state.corpusModels].sort();
  const pass = { ok: true, code: null, reason: null, corpusModels: models, activeModel: state.activeModel };
  if (models.length === 0) return pass;
  if (models.length > 1) {
    return {
      ok: false,
      code: MODEL_MISMATCH_CODE,
      reason: `the searchable corpus holds ${models.length} vector spaces (${models.join(', ')}) — `
        + `the target model ${state.activeModel} would create a mixed space`,
      corpusModels: models,
      activeModel: state.activeModel,
    };
  }
  if (models[0] !== state.activeModel) {
    return {
      ok: false,
      code: MODEL_MISMATCH_CODE,
      reason: `the target model ${state.activeModel} does not match the corpus space ${models[0]} — `
        + 'writing an embedding now would create a second vector space',
      corpusModels: models,
      activeModel: state.activeModel,
    };
  }
  return pass;
}

/**
 * Measure the distinct models of the SEARCHABLE corpus.
 *
 * Only the rows that carry an embedding count: the quarantined rows
 * (`needs_reindex = true`) hold `embedding = NULL` and live in no space.
 */
export async function readCorpusModels(reader: ModelSpaceReader): Promise<string[]> {
  const rows = await reader.allAsync<{ model: string }>(
    `SELECT DISTINCT model FROM knowledge_vectors
      WHERE embedding IS NOT NULL AND needs_reindex = FALSE AND model IS NOT NULL`,
  );
  return rows.map((r) => r.model).filter(Boolean).sort();
}

/**
 * true when the error is "the column / the table does not exist".
 *
 * The pre-migration schema (and SQLite) has neither the `embedding` column nor
 * the `needs_reindex` column ⇒ there is NO vector space yet ⇒ the guard has
 * nothing to contradict. That is NOT a failure — it is the empty corpus.
 */
function isMissingSchemaError(err: unknown): boolean {
  const e = err as { code?: string; message?: string } | null;
  if (e?.code === '42703') return true;
  const message = (e?.message ?? '').toLowerCase();
  return message.includes('no such column')
    || message.includes('no such table')
    || message.includes('does not exist');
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
    if (isMissingSchemaError(err)) return [];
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
