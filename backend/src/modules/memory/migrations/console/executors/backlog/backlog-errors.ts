/**
 * SA4E-468 / SA4E-479 — the refusal types of the `kb:backlog:*` family (moved from
 * scripts/kb-backlog/lib/kb-backlog-errors.mjs; the CLI keeps the printing and the exits).
 */

/** A refusal: one `KB_BACKLOG_*` code, exit 2, ZERO writes. */
export class BacklogRefusal extends Error {
  /** @param code refusal code @param measured measured context */
  constructor(readonly code: string, message: string, readonly measured: Record<string, unknown> = {}) {
    super(message);
  }
}

/** The overflow fix is not deployed (TDD §8.2 step 1): exit 3 in the CLI. */
export class FixNotDeployedError extends Error {
  readonly code = 'KB_BACKLOG_FIX_NOT_DEPLOYED';
  constructor(message: string) {
    super(message);
    this.name = 'FixNotDeployedError';
  }
}
