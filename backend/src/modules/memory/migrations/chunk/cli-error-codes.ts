/**
 * The machine-readable refusal codes of the controlled chunk migration.
 *
 * SA4E-460 / C2 (TDD §3.6). Every code is emitted by exactly ONE failure
 * mode; a refusal NEVER writes to the database.
 */

export const CLI_ERROR_CODES = {
  MODE_CONFLICT: 'KB_CHUNK_MODE_CONFLICT',
  WRONG_DATABASE: 'KB_CHUNK_WRONG_DATABASE',
  PROD_NOT_ALLOWED: 'KB_CHUNK_PROD_NOT_ALLOWED',
  WRITE_NOT_ALLOWED: 'KB_CHUNK_WRITE_NOT_ALLOWED',
  BACKUP_NOT_VERIFIED: 'KB_CHUNK_BACKUP_NOT_VERIFIED',
  PREREQUISITE_MISSING: 'KB_CHUNK_PREREQUISITE_MISSING',
  SCHEMA_MISMATCH: 'KB_CHUNK_SCHEMA_MISMATCH',
  LEDGER_WRITE_FAILED: 'KB_CHUNK_LEDGER_WRITE_FAILED',
  ROLLBACK_NOT_SUPPORTED: 'KB_CHUNK_ROLLBACK_NOT_SUPPORTED',
  BOOT_AUTO_APPLY_DETECTED: 'KB_CHUNK_BOOT_AUTO_APPLY_DETECTED',
  // SA4E-461 Wave 2 — migration 020 (TDD §4.2–§4.3, DPG §4.6):
  BACKFILL_INCOMPLETE: 'KB_CHUNK_BACKFILL_INCOMPLETE',
  TARGET_VERSION_INVALID: 'KB_CHUNK_TARGET_VERSION_INVALID',
  APPLY_TIMEOUT: 'KB_CHUNK_APPLY_TIMEOUT',
} as const;

/** The exit code of a guard refusal — zero writes. */
export const REFUSAL_EXIT_CODE = 2;

/** The exit code of a gate that ran but could not reconcile. */
export const FAILURE_EXIT_CODE = 1;

/** The exit code of a successful / reconciled run. */
export const SUCCESS_EXIT_CODE = 0;
