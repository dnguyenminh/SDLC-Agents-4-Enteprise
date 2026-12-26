/**
 * SA4E-467 / SA4E-479 — the READ side of the legacy bytea -> pgvector backfill (moved from
 * scripts/kb-vector-store/lib/migrate/migrate-plan.mjs). PLAN and APPLY share this reader.
 */
import type { PgQueryClient } from '../../../models/ExecutorContract.js';
import { checksumOf } from '../vector-errors.js';

/** A connection holder (the shape every vector lib takes). */
export interface ClientConn { readonly client: PgQueryClient }

/** Read the legacy vectors from `knowledge_entries` (the source of truth). */
export async function readLegacyRows(conn: ClientConn, limit: number): Promise<any[]> {
  const limitSql = limit > 0 ? ' LIMIT $1' : '';
  const res = await conn.client.query(
    `SELECT id, source, type, summary, content, vector
       FROM knowledge_entries
      WHERE vector IS NOT NULL
      ORDER BY id${limitSql}`,
    limit > 0 ? [limit] : [],
  );
  return res.rows;
}

/** The columns that actually exist on `knowledge_vectors` (the schema evolves). */
export async function vectorStoreColumns(conn: ClientConn): Promise<Set<string>> {
  const res = await conn.client.query(
    `SELECT column_name FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'knowledge_vectors'`,
  );
  return new Set(res.rows.map((r) => r.column_name));
}

/** The checksum over `(entry_id, content_hash, model, dimensions, …)`. */
export async function currentChecksum(conn: ClientConn): Promise<string> {
  const columns = await vectorStoreColumns(conn);
  const wanted = ['entry_id', 'content_hash', 'model', 'dimensions', 'backend_kind', 'needs_reindex']
    .filter((col) => columns.has(col));
  const res = await conn.client.query(`SELECT ${wanted.join(', ')} FROM knowledge_vectors ORDER BY entry_id`);
  return checksumOf(res.rows.map((r) => wanted.map((col) => `${col}=${r[col] ?? ''}`).join('|')));
}
