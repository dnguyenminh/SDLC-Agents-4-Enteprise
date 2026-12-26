/**
 * SA4E-460 / SA4E-479 — the refusal and failure types of the controlled chunk migration
 * (moved from scripts/kb-chunk-store/lib/kb-chunk-errors.mjs; the CLI re-exports them).
 * A refusal = exit 2 and ZERO writes; a failure = exit 1 (the gate ran, reconciliation failed).
 */

/** A guard refusal: one machine-readable code, nothing written. */
export class RefusalError extends Error {
  /** @param code machine-readable refusal code @param details measured context */
  constructor(readonly code: string, message: string, readonly details: Record<string, unknown> = {}) {
    super(message);
    this.name = 'RefusalError';
  }
}

/** A controlled failure: the gate ran but the schema did not reconcile. */
export class ChunkMigrationFailure extends Error {
  /** @param code machine-readable failure code @param details measured context */
  constructor(readonly code: string, message: string, readonly details: Record<string, unknown> = {}) {
    super(message);
    this.name = 'ChunkMigrationFailure';
  }
}
