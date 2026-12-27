/**
 * SA4E-460 / SA4E-479 — the live-schema view of the controlled chunk migration (READ ONLY),
 * moved from scripts/kb-chunk-store/lib/kb-chunk-schema.mjs: canonical statement lists,
 * the PostgreSQL reader of the reconciler and the version-20 probes.
 */
import { buildCanonicalVersion10Statements } from '../../../010-add-knowledge-chunk-ddl.js';
import { buildCanonicalVersion20Statements } from '../../../020-add-knowledge-chunk-project-id-ddl.js';
import { ChunkSchemaReconciler } from '../../../chunk/ChunkSchemaReconciler.js';
import type { PgQueryClient } from '../../models/ExecutorContract.js';

/** The canonical ordered statement list of version 010 (PostgreSQL). */
export function canonicalPostgresStatements(): readonly string[] {
  return buildCanonicalVersion10Statements('postgresql');
}

/** The canonical ordered statement list of version 020 (PostgreSQL). */
export function canonicalVersion20Statements(): readonly string[] {
  return buildCanonicalVersion20Statements('postgresql');
}

/** A PostgreSQL reader of the live schema (READ ONLY). */
export function createPgSchemaReader(client: PgQueryClient) {
  return {
    tableExists: (table: string) => pgTableExists(client, table),
    readLedgerRow: (version: number) => pgReadLedgerRow(client, version),
    columnExists: (table: string, column: string) => pgColumnExists(client, table, column),
  };
}

/** Does the named column exist in the CURRENT schema? A failing probe reads as absent (legacy contract). */
export async function pgColumnExists(client: PgQueryClient, table: string, column: string): Promise<boolean> {
  try {
    const res = await client.query(
      'SELECT 1 AS ok FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = $1 AND column_name = $2',
      [table, column],
    );
    return res.rows.length > 0;
  } catch {
    return false;
  }
}

/** Does the named table exist in the CURRENT schema? */
async function pgTableExists(client: PgQueryClient, table: string): Promise<boolean> {
  const res = await client.query(
    'SELECT 1 AS ok FROM information_schema.tables WHERE table_schema = current_schema() AND table_name = $1',
    [table],
  );
  return res.rows.length > 0;
}

/** The ledger row of the version; null when the table or the row is absent (the reconciler reports ABSENT). */
async function pgReadLedgerRow(client: PgQueryClient, version: number) {
  let res;
  try {
    res = await client.query(
      'SELECT version, name, applied_at, applied_by, backup_ref, statement_count, checksum FROM kb_schema_ledger WHERE version = $1',
      [version],
    );
  } catch {
    return null;
  }
  const row = res.rows[0];
  return row ? mapPgLedgerRow(row) : null;
}

/** Map the driver row onto the ledger row of the contract. */
function mapPgLedgerRow(row: Record<string, unknown>) {
  return {
    version: Number(row.version), name: String(row.name), applied_at: String(row.applied_at),
    applied_by: String(row.applied_by), backup_ref: String(row.backup_ref),
    statement_count: Number(row.statement_count), checksum: String(row.checksum),
  };
}

/** The columns of `pending_tasks` in the CURRENT schema (READ ONLY). */
export async function readPendingTaskColumns(client: PgQueryClient): Promise<string[]> {
  const res = await client.query(
    'SELECT column_name FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = $1',
    ['pending_tasks'],
  );
  return res.rows.map((row) => String(row.column_name));
}

/** Is the pgvector extension installed? (READ ONLY) */
export async function hasVectorExtension(client: PgQueryClient): Promise<boolean> {
  const res = await client.query("SELECT 1 AS ok FROM pg_extension WHERE extname = 'vector'");
  return res.rows.length > 0;
}

/** Reconcile the live schema with the ledger — READ ONLY. */
export async function reconcileChunkSchema(client: PgQueryClient) {
  return new ChunkSchemaReconciler(createPgSchemaReader(client), 'postgresql').reconcile();
}

/** Version-20 completeness probe: NULL project_id rows after apply must be 0 (DPG 4.6). */
export async function countNullProjectRows(client: PgQueryClient): Promise<number> {
  const res = await client.query('SELECT COUNT(*) AS cnt FROM knowledge_chunk_vector WHERE project_id IS NULL');
  return Number(res.rows[0]?.cnt ?? 0);
}

/** Version-20 prerequisite probe: the 010 table must exist. */
export async function chunkVectorTableExists(client: PgQueryClient): Promise<boolean> {
  return pgTableExists(client, 'knowledge_chunk_vector');
}
