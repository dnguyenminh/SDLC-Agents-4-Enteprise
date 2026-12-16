/**
 * migrate-plan.mjs — the READ side of the legacy bytea → pgvector backfill.
 *
 * SA4E-467 (TDD §4.5). The PLAN and the APPLY share this reader ⇒ the
 * classification of a run can never differ from the plan that was reported.
 */
import { checksumOf } from '../kb-vector-evidence.mjs';

/** Read the legacy vectors from `knowledge_entries` (the source of truth). */
export async function readLegacyRows(conn, limit) {
  const limitSql = limit > 0 ? ' LIMIT $1' : '';
  const params = limit > 0 ? [limit] : [];
  const res = await conn.client.query(
    `SELECT id, source, type, summary, content, vector
       FROM knowledge_entries
      WHERE vector IS NOT NULL
      ORDER BY id${limitSql}`,
    params,
  );
  return res.rows;
}

/** The columns that actually exist on `knowledge_vectors` (the schema evolves). */
export async function vectorStoreColumns(conn) {
  const res = await conn.client.query(
    `SELECT column_name FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'knowledge_vectors'`,
  );
  return new Set(res.rows.map((r) => r.column_name));
}

/** The checksum over `(entry_id, content_hash, model, dimensions, …)`. */
export async function currentChecksum(conn) {
  const columns = await vectorStoreColumns(conn);
  const wanted = ['entry_id', 'content_hash', 'model', 'dimensions', 'backend_kind', 'needs_reindex']
    .filter((col) => columns.has(col));
  const res = await conn.client.query(
    `SELECT ${wanted.join(', ')} FROM knowledge_vectors ORDER BY entry_id`,
  );
  return checksumOf(res.rows.map((r) => wanted.map((col) => `${col}=${r[col] ?? ''}`).join('|')));
}
