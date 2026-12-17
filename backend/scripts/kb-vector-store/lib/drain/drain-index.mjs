/**
 * drain-index.mjs — the ANN index maintenance of the drain (SA4E-467 TDD §4.3).
 *
 * M4 — the drain writes NEW vectors (the re-embed of the 581) ⇒ the HNSW
 * graph is filled row-by-row ⇒ it is weaker than a bulk-built one ⇒ the
 * "build AFTER the re-embed" leg of §4.3 (T+3-4) MUST run after the drain.
 *
 * The drain REINDEXes the existing index and refreshes the statistics. It
 * NEVER creates the index: G-6 gives the CREATE to the migration script
 * (`migrate-apply.mjs` → `buildAnnIndex`) — the startup-ensure does not own
 * it either.
 *
 * PURE-ish — the only I/O is the two maintenance statements.
 */

/** The HNSW index of the ANN (TDD §4.3). */
export const HNSW_INDEX_NAME = 'idx_kv_embedding_hnsw';

/** The exact T+3-4 command the operator must run when the drain could not rebuild. */
export const TPLUS3_4_COMMAND =
  `REINDEX INDEX ${HNSW_INDEX_NAME}; ANALYZE knowledge_vectors;`;

/**
 * Rebuild the ANN graph + refresh the statistics.
 *
 * Returns `{ performed: false, reason }` when the index does not exist — the
 * caller then publishes `indexRebuildRequired: true` so the operator runs
 * the migration's own build.
 *
 * ⚠️ LOCK (D9 / G-6) — `REINDEX INDEX` (WITHOUT `CONCURRENTLY`) takes an
 * ACCESS EXCLUSIVE lock on the index (and on the table for the duration of
 * the rebuild) ⇒ on a LIVE database it BLOCKS the writes of the running
 * workers. The drain is therefore a MAINTENANCE-WINDOW operation (D9): the
 * T+3 chain (drain ⇒ re-embed ⇒ benchmark) MUST run inside a maintenance
 * window, never against a live writer. `REINDEX` also cannot run inside a
 * transaction block ⇒ the call-site (`drain-vectors.mjs`) calls it OUTSIDE
 * the drain transaction.
 */
export async function rebuildAnnIndex(conn) {
  const existing = await conn.client.query(
    'SELECT indexname FROM pg_indexes WHERE indexname = $1 AND schemaname = current_schema()',
    [HNSW_INDEX_NAME]);
  if (existing.rowCount === 0) {
    return {
      performed: false,
      indexName: HNSW_INDEX_NAME,
      reason: `the ${HNSW_INDEX_NAME} index does not exist — the migration owns its creation`,
    };
  }
  await conn.client.query(`REINDEX INDEX ${HNSW_INDEX_NAME}`);
  await conn.client.query('ANALYZE knowledge_vectors');
  return {
    performed: true,
    indexName: HNSW_INDEX_NAME,
    action: 'reindexed',
    command: TPLUS3_4_COMMAND,
  };
}
