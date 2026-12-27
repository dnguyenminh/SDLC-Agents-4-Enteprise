/**
 * The model-space DECISION — SA4E-467 (B2, RE-A-2).
 *
 * The searchable corpus must live in EXACTLY ONE vector space (TDD §4.6.5
 * 467-R-3, R-14). A write path that persists an embedding while the corpus
 * holds another model would create a second space ⇒ every distance becomes
 * meaningless (AC-A.7).
 *
 * This module is the PURE part of the guard: the state, the verdict and the
 * error. The MEASUREMENT (the readers) lives in `model-space-guard.ts` — the
 * two modules have ONE direction of dependency (the guard → the decision) so
 * the decision can be unit-tested without a database.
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

/** The refusal verdict of the guard. */
function refuse(models: string[], activeModel: string, reason: string): ModelSpaceGuard {
  return { ok: false, code: MODEL_MISMATCH_CODE, reason, corpusModels: models, activeModel };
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
    return refuse(models, state.activeModel, `the searchable corpus holds ${models.length} vector spaces (${models.join(', ')}) — `
      + `the target model ${state.activeModel} would create a mixed space`);
  }
  if (models[0] !== state.activeModel) {
    return refuse(models, state.activeModel, `the target model ${state.activeModel} does not match the corpus space ${models[0]} — `
      + 'writing an embedding now would create a second vector space');
  }
  return pass;
}
