/**
 * The prerequisite guard of the controlled chunk migration.
 *
 * SA4E-460 / C2 (TDD §4.6). The controlled apply of version 010 requires:
 *   - the controlled version 009 (its backlog columns on `pending_tasks`);
 *   - the pgvector extension (`CREATE EXTENSION` is NOT part of migration 010).
 *
 * A missing prerequisite is a ZERO-WRITE refusal: the CLI exits with 2 and
 * never reaches a DDL statement.
 */
import { CLI_ERROR_CODES } from './cli-error-codes.js';
import type { GuardResult } from './cli-contract.js';

/** The columns version 009 adds to `pending_tasks` — the prerequisite of 010. */
export const MIGRATION_009_COLUMNS = ['content_hash', 'next_attempt_at', 'error_class'] as const;

/** A passing guard. */
const PASS: GuardResult = { ok: true, code: null, reason: null };

/** Build a failing guard. */
function fail(code: string, reason: string): GuardResult {
  return { ok: false, code, reason };
}

/** The columns of version 009 that are absent from the live schema. */
export function missingMigration009Columns(present: readonly string[]): string[] {
  return MIGRATION_009_COLUMNS.filter((column) => !present.includes(column));
}

/**
 * The prerequisite guard of the controlled apply.
 *
 * @param presentColumns the columns of `pending_tasks` in the live schema
 * @param vectorExtension is the pgvector extension installed?
 */
export function checkPrerequisites(
  presentColumns: readonly string[],
  vectorExtension: boolean,
): GuardResult {
  const missing = missingMigration009Columns(presentColumns);
  if (missing.length > 0) {
    return fail(
      CLI_ERROR_CODES.PREREQUISITE_MISSING,
      `migration 009 is not applied: the missing column(s) of pending_tasks are ${missing.join(', ')}`,
    );
  }
  if (!vectorExtension) {
    return fail(
      CLI_ERROR_CODES.PREREQUISITE_MISSING,
      'the pgvector extension is missing — CREATE EXTENSION is NOT part of migration 010',
    );
  }
  return PASS;
}
