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
import { checkBootPathReadOnly } from '../../../src/modules/memory/migrations/chunk/cli-contract.ts';
import { buildCanonicalVersion10Statements } from '../../../src/modules/memory/migrations/010-add-knowledge-chunk-ddl.ts';
import { buildCanonicalVersion20Statements } from '../../../src/modules/memory/migrations/020-add-knowledge-chunk-project-id-ddl.ts';

const HERE = path.dirname(fileURLToPath(import.meta.url));

/** The boot-path file that must stay read-only. */
export const BOOT_PATH_FILE = path.resolve(HERE, '../../../src/modules/memory/memory-db-bootstrap.ts');

/** The root of the memory module — the scope of the controlled-migration scan. */
export const MEMORY_MODULE_DIR = path.resolve(HERE, '../../../src/modules/memory');

/**
 * The entries that are EXEMPT from the scan.
 *
 * `migrations/` holds the controlled migrations themselves (and their tests);
 * `MigrationRunner.ts` is the controlled-only registry that may import them.
 * SA4E-461 Wave 2: `__tests__/` directories are exempt too — test fixtures
 * legitimately exercise the controlled migrations (the guard protects the
 * BOOT path; a test file is never imported by it). The production files of
 * the memory module (including `memory-db-bootstrap.ts`) stay fully scanned.
 */
const SCAN_EXEMPT_ENTRIES = ['migrations', 'MigrationRunner.ts', '__tests__'];

/** The canonical ordered statement list of version 010 (PostgreSQL). */
export function canonicalPostgresStatements() {
  return buildCanonicalVersion10Statements('postgresql');
}

/**
 * The canonical ordered statement list of version 020 (PostgreSQL) —
 * SA4E-461 Wave 2 (`add_knowledge_chunk_project_id`, TDD §4.2).
 */
export function canonicalVersion20Statements() {
  return buildCanonicalVersion20Statements('postgresql');
}

/** The source of the boot path — the static guard of the controlled apply. */
export function readBootPathSource() {
  return fs.readFileSync(BOOT_PATH_FILE, 'utf8');
}

/** Every `.ts` file of the memory module that the scan covers. */
export function listScannedMemoryFiles(dir = MEMORY_MODULE_DIR) {
  const files = [];
  collectMemoryFiles(dir, files);
  return files;
}

/** Walk the memory module — the exempt entries are skipped. */
function collectMemoryFiles(dir, files) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (SCAN_EXEMPT_ENTRIES.includes(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      collectMemoryFiles(full, files);
      continue;
    }
    if (entry.name.endsWith('.ts')) files.push(full);
  }
}

/** The sources of the scanned files — the input of the pure guard. */
export function readScannedMemorySources(dir = MEMORY_MODULE_DIR) {
  return listScannedMemoryFiles(dir).map((file) => ({
    file: path.relative(dir, file),
    source: fs.readFileSync(file, 'utf8'),
  }));
}

/**
 * The guard of the WHOLE memory module — the first violation wins.
 *
 * A violation means that a production file of the memory module imports a
 * controlled migration (009 / 010) or the controlled registry — the boot path
 * would then mutate the schema outside the controlled CLI.
 */
export function checkMemoryModuleReadOnly(sources = readScannedMemorySources()) {
  for (const entry of sources) {
    const guard = checkBootPathReadOnly(entry.source);
    if (!guard.ok) return { ...guard, file: entry.file, scanned: sources.length };
  }
  return { ok: true, code: null, reason: null, file: null, scanned: sources.length };
}

/** A PostgreSQL reader of the live schema (READ ONLY — two SELECTs). */
export function createPgSchemaReader(client) {
  return {
    tableExists: (table) => pgTableExists(client, table),
    readLedgerRow: (version) => pgReadLedgerRow(client, version),
    // SA4E-461 Wave 2 — version-20 drift detection (TDD §4.4).
    columnExists: (table, column) => pgColumnExists(client, table, column),
  };
}

/** Does the named column exist in the CURRENT schema? (READ ONLY) */
export async function pgColumnExists(client, table, column) {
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

/**
 * SA4E-461 Wave 2 — the backfill completeness probe (DPG §4.6, MANDATORY
 * post-apply check): `COUNT(*) FROM knowledge_chunk_vector WHERE project_id
 * IS NULL` MUST be 0 after a successful version-20 apply.
 */
export async function countNullProjectRows(client) {
  const res = await client.query(
    'SELECT COUNT(*) AS cnt FROM knowledge_chunk_vector WHERE project_id IS NULL',
  );
  return Number(res.rows[0]?.cnt ?? 0);
}

/**
 * SA4E-461 Wave 2 — the prerequisite probe of version 020 (B-27 pattern):
 * the `knowledge_chunk_vector` table of version 010 must exist before the
 * project_id column can be added. READ ONLY.
 */
export async function chunkVectorTableExists(client) {
  return pgTableExists(client, 'knowledge_chunk_vector');
}
