/**
 * rollback-scope.mjs — the SCOPE of the rollback (SA4E-467, B1).
 *
 * The rollback must NEVER delete a row that this ticket does not own: the
 * live rows written by `persistLiveEmbedding` (`live_onnx`) are produced by
 * the drain and CANNOT be restored by a re-migration (their task is already
 * `COMPLETED` and `knowledge_entries.vector` does not carry them).
 *
 * The ticket-owned rows are the ones whose `provenance_source` is one of
 * `TICKET_PROVENANCE_SOURCES`; every other row (including a NULL source) is
 * a LIVE row and is preserved.
 */

/** The provenance sources owned by SA4E-467. */
export const TICKET_PROVENANCE_SOURCES = [
  'legacy_bytea_converted',
  'legacy_bytea_hash_space',
  'onnx_reembed',
  'benchmark_seed',
];

/** The SQL literal of the ticket-owned sources (a constant — never user input). */
const SOURCE_LIST = TICKET_PROVENANCE_SOURCES.map((s) => `'${s}'`).join(', ');

/**
 * The exact statements of the rollback (TDD §4.8.4, scoped by B1).
 *
 * The DELETE is SCOPED: it only removes the rows this ticket wrote. The
 * legacy bytea columns are never dropped and `idx_kv_entry_uidx` is
 * intentionally kept (the ON CONFLICT upsert depends on it — D-2).
 */
export const ROLLBACK_STATEMENTS = [
  `DELETE FROM knowledge_vectors WHERE provenance_source IN (${SOURCE_LIST})`,
  'DROP INDEX IF EXISTS idx_kv_embedding_hnsw',
  'DROP INDEX IF EXISTS idx_kv_embedding_ivfflat',
  'DROP INDEX IF EXISTS idx_kv_needs_reindex',
  'DROP INDEX IF EXISTS idx_kv_model',
  'ALTER TABLE knowledge_vectors DROP COLUMN IF EXISTS embedding',
  'ALTER TABLE knowledge_vectors DROP COLUMN IF EXISTS content_hash',
  'ALTER TABLE knowledge_vectors DROP COLUMN IF EXISTS source',
  'ALTER TABLE knowledge_vectors DROP COLUMN IF EXISTS backend_kind',
  'ALTER TABLE knowledge_vectors DROP COLUMN IF EXISTS needs_reindex',
  'ALTER TABLE knowledge_vectors DROP COLUMN IF EXISTS provenance_source',
  'ALTER TABLE knowledge_vectors DROP COLUMN IF EXISTS provenance_confidence',
  'ALTER TABLE knowledge_vectors DROP COLUMN IF EXISTS embedded_at',
];

/** The row count per provenance source (the readable evidence). */
export async function countRowsBySource(conn) {
  if (!(await hasProvenanceColumn(conn))) return {};
  const res = await conn.client.query(
    `SELECT COALESCE(provenance_source, '<null>') AS source, COUNT(*)::int AS c
       FROM knowledge_vectors GROUP BY 1 ORDER BY 1`,
  );
  return Object.fromEntries(res.rows.map((r) => [r.source, r.c]));
}

/**
 * Does the provenance column still exist?
 *
 * The DDL rollback DROPS it ⇒ a second rollback runs against a table whose
 * rows carry no provenance any more. Every remaining row is then a row this
 * ticket does NOT own (the ticket rows were deleted by the first rollback)
 * ⇒ the second rollback must REFUSE, not delete them.
 */
export async function hasProvenanceColumn(conn) {
  const res = await conn.client.query(
    `SELECT COUNT(*)::int AS c FROM information_schema.columns
      WHERE table_schema = current_schema() AND table_name = 'knowledge_vectors'
        AND column_name = 'provenance_source'`,
  );
  return res.rows[0].c > 0;
}

/** The number of rows this ticket does NOT own (they MUST survive). */
export async function countLiveRows(conn) {
  if (!(await hasProvenanceColumn(conn))) {
    // The provenance column is gone ⇒ EVERY remaining row is out-of-ticket.
    const res = await conn.client.query('SELECT COUNT(*)::int AS c FROM knowledge_vectors');
    return res.rows[0].c;
  }
  const res = await conn.client.query(
    `SELECT COUNT(*)::int AS c FROM knowledge_vectors
      WHERE provenance_source IS NULL
         OR provenance_source NOT IN ($1, $2, $3, $4)`,
    TICKET_PROVENANCE_SOURCES,
  );
  return res.rows[0].c;
}

/** Delete ONLY the ticket-owned rows (the scoped DELETE, parameterised). */
export async function deleteTicketRows(conn) {
  if (!(await hasProvenanceColumn(conn))) return 0;
  const res = await conn.client.query(
    `DELETE FROM knowledge_vectors
      WHERE provenance_source IN ($1, $2, $3, $4)`,
    TICKET_PROVENANCE_SOURCES,
  );
  return res.rowCount;
}

/** The per-source delta of two breakdowns (what the DELETE removed). */
export function sourceDelta(before, after) {
  const delta = {};
  for (const [source, count] of Object.entries(before ?? {})) {
    const removed = count - (after?.[source] ?? 0);
    if (removed > 0) delta[source] = removed;
  }
  return delta;
}
