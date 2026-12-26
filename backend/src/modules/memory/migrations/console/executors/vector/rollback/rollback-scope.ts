/**
 * SA4E-467 / SA4E-479 — the SCOPED rollback of the vector store v2 (TDD §4.8.4, review B1), moved
 * from scripts/kb-vector-store/lib/rollback/rollback-scope.mjs. Only the rows this ticket wrote
 * are deleted; legacy bytea columns and idx_kv_entry_uidx are never dropped (D-2).
 */
import type { ClientConn } from '../migrate/migrate-plan.js';

/** The provenance sources owned by SA4E-467. */
export const TICKET_PROVENANCE_SOURCES: readonly string[] = [
  'legacy_bytea_converted', 'legacy_bytea_hash_space', 'onnx_reembed', 'benchmark_seed',
];

/** The SQL literal of the ticket-owned sources (a constant — never user input). */
const SOURCE_LIST = TICKET_PROVENANCE_SOURCES.map((s) => `'${s}'`).join(', ');

/** The exact statements of the rollback: scoped DELETE, then the DDL. */
export const ROLLBACK_STATEMENTS: readonly string[] = [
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

/** Does the provenance column still exist? (a second rollback must refuse, not delete) */
export async function hasProvenanceColumn(conn: ClientConn): Promise<boolean> {
  const res = await conn.client.query(
    `SELECT COUNT(*)::int AS c FROM information_schema.columns
      WHERE table_schema = current_schema() AND table_name = 'knowledge_vectors'
        AND column_name = 'provenance_source'`);
  return res.rows[0].c > 0;
}

/** The row count per provenance source (the readable evidence). */
export async function countRowsBySource(conn: ClientConn): Promise<Record<string, number>> {
  if (!(await hasProvenanceColumn(conn))) return {};
  const res = await conn.client.query(
    `SELECT COALESCE(provenance_source, '<null>') AS source, COUNT(*)::int AS c
       FROM knowledge_vectors GROUP BY 1 ORDER BY 1`);
  return Object.fromEntries(res.rows.map((r) => [r.source, r.c]));
}

/** The number of rows this ticket does NOT own (they MUST survive). */
export async function countLiveRows(conn: ClientConn): Promise<number> {
  if (!(await hasProvenanceColumn(conn))) {
    return (await conn.client.query('SELECT COUNT(*)::int AS c FROM knowledge_vectors')).rows[0].c;
  }
  const res = await conn.client.query(
    `SELECT COUNT(*)::int AS c FROM knowledge_vectors
      WHERE provenance_source IS NULL
         OR provenance_source NOT IN ($1, $2, $3, $4)`, [...TICKET_PROVENANCE_SOURCES]);
  return res.rows[0].c;
}

/** Delete ONLY the ticket-owned rows (the scoped DELETE, parameterised). */
export async function deleteTicketRows(conn: ClientConn): Promise<number> {
  if (!(await hasProvenanceColumn(conn))) return 0;
  const res = await conn.client.query(
    'DELETE FROM knowledge_vectors WHERE provenance_source IN ($1, $2, $3, $4)', [...TICKET_PROVENANCE_SOURCES]);
  return res.rowCount ?? 0;
}

/** The per-source delta of two breakdowns (what the DELETE removed). */
export function sourceDelta(before: Record<string, number> | null | undefined, after: Record<string, number> | null | undefined): Record<string, number> {
  const delta: Record<string, number> = {};
  for (const [source, count] of Object.entries(before ?? {})) {
    const removed = count - (after?.[source] ?? 0);
    if (removed > 0) delta[source] = removed;
  }
  return delta;
}
