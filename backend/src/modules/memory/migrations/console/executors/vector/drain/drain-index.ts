/**
 * SA4E-467 / SA4E-479 — ANN index maintenance after the drain (TDD §4.3, M4), moved from
 * scripts/kb-vector-store/lib/drain/drain-index.mjs. The drain REINDEXes, it never CREATEs
 * (G-6: the migration owns the CREATE). REINDEX takes ACCESS EXCLUSIVE and cannot run in a
 * transaction block: maintenance-window operation (D9), called outside the drain transaction.
 */
import type { ClientConn } from '../migrate/migrate-plan.js';

/** The HNSW index of the ANN (TDD §4.3). */
export const HNSW_INDEX_NAME = 'idx_kv_embedding_hnsw';
/** The exact T+3-4 command when the drain could not rebuild. */
export const TPLUS3_4_COMMAND = `REINDEX INDEX ${HNSW_INDEX_NAME}; ANALYZE knowledge_vectors;`;

/** Rebuild the ANN graph + refresh the statistics; `performed: false` when the index does not exist. */
export async function rebuildAnnIndex(conn: ClientConn) {
  const existing = await conn.client.query(
    'SELECT indexname FROM pg_indexes WHERE indexname = $1 AND schemaname = current_schema()', [HNSW_INDEX_NAME]);
  if ((existing.rowCount ?? 0) === 0) {
    return {
      performed: false, indexName: HNSW_INDEX_NAME,
      reason: `the ${HNSW_INDEX_NAME} index does not exist — the migration owns its creation`,
    } as Record<string, any>;
  }
  await conn.client.query(`REINDEX INDEX ${HNSW_INDEX_NAME}`);
  await conn.client.query('ANALYZE knowledge_vectors');
  return { performed: true, indexName: HNSW_INDEX_NAME, action: 'reindexed', command: TPLUS3_4_COMMAND } as Record<string, any>;
}
