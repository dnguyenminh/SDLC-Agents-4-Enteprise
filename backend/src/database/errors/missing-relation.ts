/**
 * Missing-relation detection — the ONLY database error the fail-soft read paths may tolerate.
 *
 * A counter that reads an optional table (chunk store, pre-migration schema) may report zeroes
 * when the TABLE does not exist yet; every other database error must be logged and rethrown.
 */
/** PostgreSQL SQLSTATE of `undefined_table`. */
const PG_UNDEFINED_TABLE = '42P01';
/**
 * Is the error a "the table does not exist" error (either engine)?
 * @param err the caught value
 */
export function isMissingTableError(err: unknown): boolean {
  if ((err as { code?: string } | null)?.code === PG_UNDEFINED_TABLE) return true;
  const message = String((err as Error | null)?.message ?? err).toLowerCase();
  return message.includes('no such table') || /relation "?[\w.]+"? does not exist/.test(message);
}
