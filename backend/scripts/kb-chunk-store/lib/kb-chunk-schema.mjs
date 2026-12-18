/**
 * kb-chunk-schema.mjs — the live-schema view of the controlled chunk CLI.
 *
 * SA4E-460 / C2 (TDD §4.6). READ-ONLY helpers: the canonical statement list
 * (the checksum source), the PostgreSQL reader of the reconciler and the
 * static scan of the boot path (the boot path must NEVER apply 009/010).
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ChunkSchemaReconciler } from '../../../src/modules/memory/migrations/chunk/ChunkSchemaReconciler.ts';
import { buildCanonicalVersion10Statements } from '../../../src/modules/memory/migrations/010-add-knowledge-chunk-ddl.ts';

const HERE = path.dirname(fileURLToPath(import.meta.url));

/** The boot-path file that must stay read-only. */
export const BOOT_PATH_FILE = path.resolve(HERE, '../../../src/modules/memory/memory-db-bootstrap.ts');

/** The canonical ordered statement list of version 010 (PostgreSQL). */
export function canonicalPostgresStatements() {
  return buildCanonicalVersion10Statements('postgresql');
}

/** The source of the boot path — the static guard of the controlled apply. */
export function readBootPathSource() {
  return fs.readFileSync(BOOT_PATH_FILE, 'utf8');
}

/** A PostgreSQL reader of the live schema (READ ONLY — two SELECTs). */
export function createPgSchemaReader(client) {
  return {
    tableExists: (table) => pgTableExists(client, table),
    readLedgerRow: (version) => pgReadLedgerRow(client, version),
  };
}

/** Does the named table exist in the CURRENT schema? */
async function pgTableExists(client, table) {
  const res = await client.query(
    'SELECT 1 AS ok FROM information_schema.tables WHERE table_schema = current_schema() AND table_name = $1',
    [table],
  );
  return res.rows.length > 0;
}

/** The ledger row of the version — `null` when the table or the row is absent. */
async function pgReadLedgerRow(client, version) {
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
function mapPgLedgerRow(row) {
  return {
    version: Number(row.version),
    name: String(row.name),
    applied_at: String(row.applied_at),
    applied_by: String(row.applied_by),
    backup_ref: String(row.backup_ref),
    statement_count: Number(row.statement_count),
    checksum: String(row.checksum),
  };
}

/** The columns of `pending_tasks` in the CURRENT schema (READ ONLY). */
export async function readPendingTaskColumns(client) {
  const res = await client.query(
    'SELECT column_name FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = $1',
    ['pending_tasks'],
  );
  return res.rows.map((row) => String(row.column_name));
}

/** Is the pgvector extension installed? (READ ONLY) */
export async function hasVectorExtension(client) {
  const res = await client.query("SELECT 1 AS ok FROM pg_extension WHERE extname = 'vector'");
  return res.rows.length > 0;
}

/** Reconcile the live schema with the ledger — READ ONLY. */
export async function reconcileChunkSchema(client) {
  const reader = createPgSchemaReader(client);
  return new ChunkSchemaReconciler(reader, 'postgresql').reconcile();
}
