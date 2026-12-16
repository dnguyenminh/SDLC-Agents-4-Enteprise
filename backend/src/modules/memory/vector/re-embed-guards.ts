/**
 * The abort rules of the re-embed pass — SA4E-467 (TDD §4.6.5, §7.2a).
 *
 * RE-A-1 the active backend is NOT `onnx`      ⇒ abort the whole pass
 * RE-A-2 the active model ≠ the target space   ⇒ abort (`KB_VECTOR_MODEL_MISMATCH`)
 * RE-A-3 the target database is not allowed     ⇒ abort (the P-5 target guard)
 * RE-A-4 the write / backup guards are missing  ⇒ abort (P-6)
 * RE-A-5 a single entry fails                  ⇒ that task alone fails
 */

import type { VectorBackendKind } from './models.js';

/** The machine-readable abort codes of the re-embed pass. */
export const REEMBED_ERRORS = {
  BACKEND_NOT_ONNX: 'KB_VECTOR_BACKEND_NOT_ONNX',
  MODEL_MISMATCH: 'KB_VECTOR_MODEL_MISMATCH',
  WRONG_DATABASE: 'KB_VECTOR_WRONG_DATABASE',
  WRITE_NOT_ALLOWED: 'KB_VECTOR_WRITE_NOT_ALLOWED',
  BACKUP_NOT_VERIFIED: 'KB_VECTOR_BACKUP_NOT_VERIFIED',
} as const;

/** The outcome of a precondition check. */
export interface ReembedGuard {
  readonly ok: boolean;
  readonly code: string | null;
  readonly reason: string | null;
}

/** The preconditions of the pass (TDD §7.2a). */
export interface ReembedPreconditions {
  /** The backend that produced the vectors (must be `onnx`). */
  readonly backendKind: VectorBackendKind;
  /** The model id of the active ONNX backend. */
  readonly activeModel: string;
  /** The model id recorded on the target space (the migrated ONNX rows). */
  readonly targetModel: string;
  /** The connected database (must be the UAT unless prod is allowed). */
  readonly database: string;
  /** true when the prod target is explicitly allowed. */
  readonly allowProd: boolean;
  /** true when `KB_VECTOR_ALLOW_WRITE=1`. */
  readonly allowWrite: boolean;
  /** true when `KB_VECTOR_BACKUP_VERIFIED=1`. */
  readonly backupVerified: boolean;
}

/** The UAT database — the default (and the only writable target by default). */
export const REEMBED_UAT_DATABASE = 'sa4e_db_uat';

/** The prod database — writable only with an explicit opt-in. */
export const REEMBED_PROD_DATABASE = 'sa4e_db';

/** Check the abort rules of the pass — the FIRST thing the pass does. */
export function checkReembedPreconditions(pre: ReembedPreconditions): ReembedGuard {
  if (pre.backendKind !== 'onnx') {
    return {
      ok: false,
      code: REEMBED_ERRORS.BACKEND_NOT_ONNX,
      reason: `the active embedding backend is ${pre.backendKind} — a hash vector must never reach the ONNX column`,
    };
  }
  if (pre.activeModel !== pre.targetModel) {
    return {
      ok: false,
      code: REEMBED_ERRORS.MODEL_MISMATCH,
      reason: `the active model ${pre.activeModel} does not match the target space ${pre.targetModel}`,
    };
  }
  if (pre.database !== REEMBED_UAT_DATABASE) {
    if (pre.database !== REEMBED_PROD_DATABASE || !pre.allowProd) {
      return {
        ok: false,
        code: REEMBED_ERRORS.WRONG_DATABASE,
        reason: `the target database ${pre.database} is not allowed`,
      };
    }
  }
  if (!pre.allowWrite) {
    return {
      ok: false,
      code: REEMBED_ERRORS.WRITE_NOT_ALLOWED,
      reason: 'writes are not allowed: set KB_VECTOR_ALLOW_WRITE=1',
    };
  }
  if (!pre.backupVerified) {
    return {
      ok: false,
      code: REEMBED_ERRORS.BACKUP_NOT_VERIFIED,
      reason: 'the backup is not verified: set KB_VECTOR_BACKUP_VERIFIED=1',
    };
  }
  return { ok: true, code: null, reason: null };
}
