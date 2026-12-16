/**
 * The machine-readable refusal codes of the `kb:vector:*` scripts.
 *
 * SA4E-467 (TDD §4.8.2.1). The codes live in their own module so the CLI
 * contract file keeps its size budget — the contract file re-exports them.
 */

/** The machine-readable refusal codes (TDD §4.8.2.1). */
export const CLI_ERROR_CODES = {
  MODE_CONFLICT: 'KB_VECTOR_MODE_CONFLICT',
  WRONG_DATABASE: 'KB_VECTOR_WRONG_DATABASE',
  PROD_NOT_ALLOWED: 'KB_VECTOR_PROD_NOT_ALLOWED',
  WRITE_NOT_ALLOWED: 'KB_VECTOR_WRITE_NOT_ALLOWED',
  BACKUP_NOT_VERIFIED: 'KB_VECTOR_BACKUP_NOT_VERIFIED',
  /** B3 — the benchmark refuses a stale corpus (G-1 fails). */
  STALE_CORPUS: 'KB_VECTOR_BENCH_STALE_CORPUS',
  /** B2 — the model-space guard refuses a write into a mixed space. */
  MODEL_MISMATCH: 'KB_VECTOR_MODEL_MISMATCH',
  /** M9 — `pending_tasks.content_hash` is missing (SA4E-468 migration 009). */
  CONTENT_HASH_COLUMN_MISSING: 'KB_VECTOR_CONTENT_HASH_COLUMN_MISSING',
  /** G-3 — the ≥10k benchmark artefact is not an admissible V-7 proof. */
  V7_PROOF_INVALID: 'KB_VECTOR_V7_PROOF_INVALID',
  /** G-6 — the startup ensure does NOT create the `vector` extension. */
  EXTENSION_MISSING: 'KB_VECTOR_EXTENSION_MISSING',
} as const;
