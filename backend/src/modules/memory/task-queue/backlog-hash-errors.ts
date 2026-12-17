/**
 * The R7 refusals — the 23505 mapping + the HARD STOP — SA4E-468.
 *
 * TDD §7.4.3: the shipped plumbing routes EVERY error through `refuse()`
 * (exit code 2), so the exit code `1 = a query failed` is NOT reachable.
 * The raw PostgreSQL unique violation (`23505`) MUST be mapped explicitly to
 * `KB_BACKLOG_DUPLICATE_RESOLUTION_PENDING` — the pass is rolled back and the
 * operator is told that the group needs a manual triage.
 */
import { BACKLOG_ERROR_CODES } from './backlog-cli-guards.js';

/** The NEW refusal code of the R7 batch (TDD §7.4.3). */
export const DUPLICATE_RESOLUTION_PENDING =
  BACKLOG_ERROR_CODES.DUPLICATE_RESOLUTION_PENDING;

/** A refusal of the R7 batch — the CLI prints the code and exits with 2. */
export class BacklogHashRefusal extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly details: Record<string, unknown> = {},
  ) {
    super(message);
    this.name = 'BacklogHashRefusal';
  }
}

/** The raw driver code of the error (`23505` on PostgreSQL). */
export function driverCodeOf(err: unknown): string | null {
  const code = (err as { code?: unknown } | null)?.code;
  if (typeof code === 'string' && code.length > 0) return code;
  const message = (err as { message?: unknown } | null)?.message;
  if (typeof message !== 'string') return null;
  const match = /SQLITE_CONSTRAINT[_A-Z]*/.exec(message);
  return match ? match[0] : null;
}

/** The constraint the server reported (`idx_pending_tasks_dedupe` on PostgreSQL). */
export function constraintOf(err: unknown): string | null {
  const constraint = (err as { constraint?: unknown } | null)?.constraint;
  if (typeof constraint === 'string' && constraint.length > 0) return constraint;
  const message = (err as { message?: unknown } | null)?.message;
  if (typeof message !== 'string') return null;
  const match = /UNIQUE constraint failed: ([^\n]+)/i.exec(message);
  return match ? match[1].trim() : null;
}

/**
 * Is the error a unique-constraint violation?
 *
 * PostgreSQL reports `23505`; SQLite reports `SQLITE_CONSTRAINT` with the
 * message `UNIQUE constraint failed: …`. Both are the SAME behaviour — the
 * partial unique index rejected the write.
 */
export function isUniqueViolation(err: unknown): boolean {
  const code = driverCodeOf(err) ?? '';
  if (code === '23505') return true;
  if (code.startsWith('SQLITE_CONSTRAINT')) return true;
  const message = (err as { message?: unknown } | null)?.message;
  return typeof message === 'string' && message.includes('UNIQUE constraint failed');
}

/** The name of the partial unique index that protects the live rows. */
export const DEDUPE_INDEX_NAME = 'idx_pending_tasks_dedupe';

/** The columns of the dedupe index — the key of the partial unique index. */
const DEDUPE_INDEX_COLUMNS = ['entry_id', 'task_type', 'content_hash'] as const;

/**
 * Does the constraint identify the dedupe index?
 *
 * PostgreSQL reports the INDEX name (`idx_pending_tasks_dedupe`); SQLite
 * reports the COLUMN list of the index (`pending_tasks.entry_id,
 * pending_tasks.task_type, pending_tasks.content_hash`) — both are accepted,
 * both are the SAME index.
 */
export function isDedupeIndexConstraint(constraint: string | null): boolean {
  if (!constraint) return false;
  if (constraint.includes(DEDUPE_INDEX_NAME)) return true;
  return DEDUPE_INDEX_COLUMNS.every((column) => constraint.includes(column));
}

/**
 * Is the error a unique violation raised by the DEDUPE INDEX?
 *
 * The driver code proves it is a unique violation (`23505` on PostgreSQL,
 * `SQLITE_CONSTRAINT*` on SQLite) and the constraint proves it is the dedupe
 * index and not another unique constraint (SA4E‑468 R7.1 / D33 — the evidence
 * must name the index that protects the live rows).
 */
export function isDedupeIndexViolation(err: unknown): boolean {
  const code = driverCodeOf(err) ?? '';
  const unique = code === '23505' || code.startsWith('SQLITE_CONSTRAINT');
  return unique && isDedupeIndexConstraint(constraintOf(err));
}

/** Map a unique violation to the R7 refusal — the pass is rolled back by the caller. */
export function toDuplicateResolutionPending(
  err: unknown, details: Record<string, unknown> = {},
): BacklogHashRefusal {
  const code = driverCodeOf(err);
  const constraint = constraintOf(err);
  const message = (err as { message?: unknown } | null)?.message;
  return new BacklogHashRefusal(
    DUPLICATE_RESOLUTION_PENDING,
    `the dedupe index rejected the backfill (${code ?? 'unknown'}${constraint ? `, constraint ${constraint}` : ''})`
    + ` — the pass was rolled back, ZERO writes survive: ${typeof message === 'string' ? message : String(err)}`,
    { ...details, driverCode: code, constraint },
  );
}
