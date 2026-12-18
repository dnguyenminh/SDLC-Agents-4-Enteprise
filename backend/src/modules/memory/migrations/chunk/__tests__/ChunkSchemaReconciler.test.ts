/**
 * SA4E-460 UT — the read-only chunk schema reconciler (C2 / TDD §4.6).
 *
 * The verdict must fail in BOTH directions: a ledger row without its schema
 * and a schema without its ledger row.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { SqliteAdapter } from '../../../../../database/adapters/SqliteAdapter.js';
import { applyChunkMigration } from '../../010-add-knowledge-chunk.js';
import { buildCanonicalVersion10Statements } from '../../010-add-knowledge-chunk-ddl.js';
import { ChunkSchemaReconciler } from '../ChunkSchemaReconciler.js';
import { createAdapterSchemaReader } from '../ChunkSchemaReader.js';

const BASE_SCHEMA = `
CREATE TABLE IF NOT EXISTS knowledge_entries (
  id INTEGER PRIMARY KEY AUTOINCREMENT, content TEXT NOT NULL, summary TEXT NOT NULL,
  type TEXT NOT NULL, tier TEXT NOT NULL DEFAULT 'WORKING', scope TEXT NOT NULL DEFAULT 'USER',
  user_id TEXT DEFAULT NULL, project_id TEXT DEFAULT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS memory_audit (
  id INTEGER PRIMARY KEY AUTOINCREMENT, operation TEXT NOT NULL, entry_id INTEGER,
  session_id TEXT, agent_name TEXT, details TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS search_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT, query TEXT NOT NULL,
  result_count INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
`;

describe('SA4E-460 UT — ChunkSchemaReconciler (C2)', () => {
  let db: SqliteAdapter;

  beforeEach(async () => {
    db = new SqliteAdapter(':memory:');
    await db.connect();
    await db.exec(BASE_SCHEMA);
  });

  afterEach(async () => { await db.disconnect(); });

  it('UT-CSR-01: PASS — the ledger row and the live schema agree', async () => {
    await applyChunkMigration(db, { appliedBy: 'dev-agent', backupRef: 'backup-001' });
    const result = await reconcile(db);
    expect(result.verdict).toBe('PASS');
    expect(result.reconciled).toBe(true);
    expect(result.httpStatus).toBe(200);
    expect(result.status).toBe('healthy');
    expect(result.ledgerVersion).toBe(10);
    expect(result.liveVersion).toBe(10);
    expect(result.missingTables).toEqual([]);
  });

  it('UT-CSR-02: FAIL — a ledger row without its schema is a mismatch', async () => {
    await db.exec(`
      CREATE TABLE kb_schema_ledger (
        version INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE,
        applied_at TEXT NOT NULL, applied_by TEXT NOT NULL, backup_ref TEXT NOT NULL,
        statement_count INTEGER NOT NULL, checksum TEXT NOT NULL
      );
      INSERT INTO kb_schema_ledger VALUES (10, 'add_knowledge_chunk', '2026-12-18T00:00:00.000Z', 'dev-agent', 'backup-001', 1, 'abc');
    `);
    const result = await reconcile(db);
    expect(result.verdict).toBe('FAIL');
    expect(result.reasonCode).toBe('KB_CHUNK_SCHEMA_MISMATCH');
    expect(result.httpStatus).toBe(503);
    expect(result.status).toBe('unhealthy');
    expect(result.missingTables.length).toBe(3);
  });

  it('UT-CSR-03: FAIL — a schema without its ledger row is a mismatch', async () => {
    await applyChunkSchemaOnly(db);
    const result = await reconcile(db);
    expect(result.verdict).toBe('FAIL');
    expect(result.reasonCode).toBe('KB_CHUNK_SCHEMA_MISMATCH');
    expect(result.httpStatus).toBe(503);
    expect(result.ledgerVersion).toBeNull();
    expect(result.liveVersion).toBe(10);
  });

  it('UT-CSR-04: ABSENT — a never-installed chunk schema is not a mismatch', async () => {
    const result = await reconcile(db);
    expect(result.verdict).toBe('ABSENT');
    expect(result.reconciled).toBe(false);
    expect(result.httpStatus).toBe(503);
    expect(result.reasonCode).toBeNull();
  });

  it('UT-CSR-05: the reconciler is READ ONLY — it never mutates the schema', async () => {
    await applyChunkMigration(db, { appliedBy: 'dev-agent', backupRef: 'backup-001' });
    const before = await db.getTableNames();
    const beforeRow = await db.getAsync<{ checksum: string }>('SELECT checksum FROM kb_schema_ledger WHERE version = 10');
    await reconcile(db);
    expect(await db.getTableNames()).toEqual(before);
    const afterRow = await db.getAsync<{ checksum: string }>('SELECT checksum FROM kb_schema_ledger WHERE version = 10');
    expect(afterRow?.checksum).toBe(beforeRow?.checksum);
  });

  it('UT-CSR-06: FAIL — a ledger checksum that differs from the canonical list', async () => {
    await applyChunkMigration(db, { appliedBy: 'dev-agent', backupRef: 'backup-001' });
    await db.runAsync('UPDATE kb_schema_ledger SET checksum = ? WHERE version = 10', ['0'.repeat(64)]);
    const result = await reconcile(db);
    expect(result.verdict).toBe('FAIL');
    expect(result.reasonCode).toBe('KB_CHUNK_SCHEMA_MISMATCH');
    expect(result.httpStatus).toBe(503);
  });
});

/** Reconcile the live in-memory schema with the ledger. */
function reconcile(db: SqliteAdapter) {
  return new ChunkSchemaReconciler(createAdapterSchemaReader(db), 'sqlite').reconcile();
}

/** Create the chunk schema WITHOUT the ledger row (the second mismatch direction). */
async function applyChunkSchemaOnly(db: SqliteAdapter): Promise<void> {
  const statements = buildCanonicalVersion10Statements('sqlite');
  for (const statement of statements) {
    if (/^(ALTER TABLE|UPDATE memory_audit)/i.test(statement)) continue;
    await db.execAsync(statement);
  }
}
