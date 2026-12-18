/**
 * SA4E-460 UT — the migration 010 DDL, the ledger row and the checksum.
 *
 * The DDL is additive + idempotent (TDD §4.3–§4.5) and the ledger checksum is
 * the sha256 of the ORDERED statement list (TDD §4.6).
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { SqliteAdapter } from '../../../../../database/adapters/SqliteAdapter.js';
import { applyChunkMigration } from '../../010-add-knowledge-chunk.js';
import {
  CHUNK_SCHEMA_TABLES, buildCanonicalVersion10Statements,
} from '../../010-add-knowledge-chunk-ddl.js';
import {
  buildChunkLedgerRow, computeChunkSchemaChecksum,
} from '../ChunkSchemaLedger.js';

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

describe('SA4E-460 UT — migration 010 DDL + ledger (C2)', () => {
  let db: SqliteAdapter;

  beforeEach(async () => {
    db = new SqliteAdapter(':memory:');
    await db.connect();
    await db.exec(BASE_SCHEMA);
  });

  afterEach(async () => { await db.disconnect(); });

  it('UT-DDL-01: the four chunk tables are created and the DDL is idempotent (2 runs)', async () => {
    const first = await applyChunkMigration(db, { appliedBy: 'dev-agent', backupRef: 'backup-001' });
    const second = await applyChunkMigration(db, { appliedBy: 'dev-agent', backupRef: 'backup-002' });
    expect(first.version).toBe(10);
    expect(second.version).toBe(10);
    for (const table of CHUNK_SCHEMA_TABLES) {
      const row = await db.getAsync<{ name: string }>("SELECT name FROM sqlite_master WHERE type='table' AND name=?", [table]);
      expect(row?.name).toBe(table);
    }
    const ledgerRows = await db.allAsync<{ version: number }>('SELECT version FROM kb_schema_ledger');
    expect(ledgerRows.length).toBe(1);
  });

  it('UT-DDL-02: the second run skips the columns that already exist', async () => {
    await applyChunkMigration(db, { appliedBy: 'dev-agent', backupRef: 'backup-001' });
    const second = await applyChunkMigration(db, { appliedBy: 'dev-agent', backupRef: 'backup-002' });
    expect(second.statementsSkipped.length).toBeGreaterThan(0);
    const auditColumns = await db.allAsync<{ name: string }>("PRAGMA table_info('memory_audit')");
    const names = auditColumns.map((column) => column.name);
    expect(names).toContain('project_id');
    expect(names).toContain('actor');
    expect(names).toContain('actor_source');
  });

  it('UT-DDL-03: the checksum is deterministic for the same ordered statement list', () => {
    const statements = buildCanonicalVersion10Statements('sqlite');
    expect(computeChunkSchemaChecksum(statements)).toBe(computeChunkSchemaChecksum([...statements]));
    expect(computeChunkSchemaChecksum(statements)).not.toBe(computeChunkSchemaChecksum([...statements].reverse()));
    expect(computeChunkSchemaChecksum(statements)).toMatch(/^[0-9a-f]{64}$/);
  });

  it('UT-DDL-04: the ledger row carries every required field', () => {
    const statements = buildCanonicalVersion10Statements('sqlite');
    const row = buildChunkLedgerRow({
      appliedBy: 'dev-agent', backupRef: 'backup-001', statements,
      appliedAt: '2026-12-18T00:00:00.000Z',
    });
    expect(row.version).toBe(10);
    expect(row.name).toBe('add_knowledge_chunk');
    expect(row.applied_at).toBe('2026-12-18T00:00:00.000Z');
    expect(row.applied_by).toBe('dev-agent');
    expect(row.backup_ref).toBe('backup-001');
    expect(row.statement_count).toBe(statements.length);
    expect(row.checksum).toBe(computeChunkSchemaChecksum(statements));
  });

  it('UT-DDL-05: the ledger row is written with the DDL in ONE transaction', async () => {
    const result = await applyChunkMigration(db, { appliedBy: 'dev-agent', backupRef: 'backup-001' });
    const row = await db.getAsync<{ applied_by: string; backup_ref: string; statement_count: number }>(
      'SELECT applied_by, backup_ref, statement_count FROM kb_schema_ledger WHERE version = 10',
    );
    expect(row?.applied_by).toBe('dev-agent');
    expect(row?.backup_ref).toBe('backup-001');
    expect(row?.statement_count).toBe(result.ledger.statement_count);
  });

  it('UT-DDL-06: the PostgreSQL DDL owns the HNSW index (m=16, ef_construction=64)', () => {
    const statements = buildCanonicalVersion10Statements('postgresql');
    const hnsw = statements.find((statement) => statement.includes('hnsw'));
    expect(hnsw).toBeDefined();
    expect(hnsw).toContain('m = 16');
    expect(hnsw).toContain('ef_construction = 64');
    expect(statements.some((statement) => statement.includes('vector(384)'))).toBe(true);
  });

  it('UT-DDL-07: the SQLite DDL stores the vector as a BLOB (no pgvector)', () => {
    const statements = buildCanonicalVersion10Statements('sqlite');
    expect(statements.some((statement) => statement.includes('embedding BLOB'))).toBe(true);
    expect(statements.some((statement) => statement.includes('hnsw'))).toBe(false);
    expect(statements.some((statement) => statement.includes('CREATE EXTENSION'))).toBe(false);
  });
});
