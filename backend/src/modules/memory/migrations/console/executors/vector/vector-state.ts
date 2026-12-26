/**
 * SA4E-479 — the provenance-count state of `v467-vector-migrate` (TDD 3.1): schema columns,
 * legacy entries without a provenance-carrying vector row, and the HNSW index. READ ONLY.
 */
import type { PgQueryClient } from '../../models/ExecutorContract.js';
import type { MigrationStatus } from '../../models/MigrationStatus.js';
import { HNSW_INDEX_NAME } from './migrate/migrate-apply.js';

/** The measured migrate state. */
export interface VectorMigrateState {
  readonly schemaPresent: boolean;
  /** Legacy entries that have no vector row with a provenance yet. */
  readonly pendingRows: number;
  readonly indexPresent: boolean;
  readonly vectorRows: number;
}

/** Does `knowledge_vectors` carry the v2 columns (embedding + provenance_source)? */
async function schemaPresent(client: PgQueryClient): Promise<boolean> {
  const res = await client.query(
    `SELECT COUNT(*)::int AS c FROM information_schema.columns
      WHERE table_schema = current_schema() AND table_name = 'knowledge_vectors'
        AND column_name IN ('embedding', 'provenance_source')`);
  return res.rows[0].c === 2;
}

/** Legacy entries still to migrate. */
async function pendingRows(client: PgQueryClient, schema: boolean): Promise<number> {
  const sql = schema
    ? `SELECT COUNT(*)::int AS c FROM knowledge_entries e WHERE e.vector IS NOT NULL
         AND NOT EXISTS (SELECT 1 FROM knowledge_vectors v WHERE v.entry_id = e.id AND v.provenance_source IS NOT NULL)`
    : 'SELECT COUNT(*)::int AS c FROM knowledge_entries WHERE vector IS NOT NULL';
  return (await client.query(sql)).rows[0].c;
}

/** Measure the state. */
export async function readVectorMigrateState(client: PgQueryClient): Promise<VectorMigrateState> {
  const schema = await schemaPresent(client);
  const idx = await client.query('SELECT 1 FROM pg_indexes WHERE indexname = $1 AND schemaname = current_schema()', [HNSW_INDEX_NAME]);
  const vectors = await client.query('SELECT COUNT(*)::int AS c FROM knowledge_vectors');
  return { schemaPresent: schema, pendingRows: await pendingRows(client, schema), indexPresent: (idx.rowCount ?? 0) > 0, vectorRows: vectors.rows[0].c };
}

/** Status from the measured state. */
export function vectorMigrateStatus(s: VectorMigrateState): MigrationStatus {
  if (!s.schemaPresent) return 'not-applied';
  return s.pendingRows === 0 && s.indexPresent ? 'applied' : 'partially-applied';
}

/** Pending change count: rows to write + missing schema + missing index. */
export function vectorMigrateChanges(s: VectorMigrateState): number {
  return s.pendingRows + (s.schemaPresent ? 0 : 1) + (s.indexPresent ? 0 : 1);
}
