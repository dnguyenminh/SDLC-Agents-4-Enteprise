/**
 * Missing-column detection — SA4E-468 (G6).
 *
 * The backlog columns (`error_class`, `dead_lettered_at`, `next_attempt_at`,
 * `content_hash`) only exist after migration 009. A write that targets a
 * column the live schema does not have is the ONLY error the fail-soft paths
 * may tolerate; every other database error must be logged and rethrown.
 */

import { DEAD_LETTER_MARKER_MISSING_CODE } from './dead-letter.js';

/** PostgreSQL SQLSTATE of `undefined_column`. */
const PG_UNDEFINED_COLUMN = '42703';

/**
 * Is the error a "the column does not exist" error (either engine)?
 * @param err the caught value
 */
export function isMissingColumnError(err: unknown): boolean {
  const code = String((err as { code?: string } | null)?.code ?? '');
  if (code === PG_UNDEFINED_COLUMN || code === DEAD_LETTER_MARKER_MISSING_CODE) return true;
  const message = String((err as Error | null)?.message ?? err).toLowerCase();
  return message.includes('no such column')
    || message.includes('has no column named')
    || /column "?[\w.]+"? (of relation "?[\w.]+"? )?does not exist/.test(message);
}
