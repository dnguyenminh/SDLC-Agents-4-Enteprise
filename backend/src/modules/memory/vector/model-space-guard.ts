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

/** Measure + decide in one call (the shape the scripts use). */
export async function guardModelSpace(
  reader: ModelSpaceReader,
  activeModel: string,
): Promise<ModelSpaceGuard> {
  const corpusModels = await readCorpusModels(reader);
  return checkModelSpace({ corpusModels, activeModel });
}
