/**
 * SA4E-479 Delta 1 — chunkSchemaStatus on bare in-memory SQLite: the probe
 * reports the hybrid chunk schema, the console tables, the generation tables
 * and the ledger versions. Only throw-away in-memory DBs — never sa4e_db.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { SqliteAdapter } from '../../../../../../database/adapters/SqliteAdapter.js';
import { MEMORY_SCHEMA } from '../../../../schema/index.js';
import { applyChunkMigration } from '../../../../migrations/010-add-knowledge-chunk.js';
import { applyChunkMigration020 } from '../../../../migrations/020-add-knowledge-chunk-project-id.js';
import { ensureConsoleSchema } from '../ConsoleSchemaBootstrap.js';
import { chunkSchemaStatus } from '../ChunkSchemaStatus.js';

/** The controlled-apply options of the tests. */
const OPTS = { appliedBy: 'test-agent', backupRef: 'test-backup' };

describe('chunkSchemaStatus (SQLite, in-memory)', () => {
  let db: SqliteAdapter;
  beforeEach(async () => {
    db = new SqliteAdapter(':memory:');
    await db.connect();
  });
  afterEach(async () => { await db.disconnect(); });

  it('bare MEMORY_SCHEMA: hybrid chunk schema missing, console + generation tables absent', async () => {
    await db.execAsync(MEMORY_SCHEMA);
    const status = await chunkSchemaStatus(db);
    expect(status.hybridChunkSchemaMissing).toBe(true);
    expect(status.missing).toEqual([
      'knowledge_chunk', 'knowledge_chunk_vector', 'knowledge_quarantine', 'kb_schema_ledger',
    ]);
    expect(status.ledgerVersions).toEqual([]);
    expect(status.consoleTables).toEqual({ migration_jobs: false, migration_backups: false });
    expect(status.generationTables).toEqual({ generation_citations: false, generation_jobs: false });
  });

  it('after ensureConsoleSchema + 010 + 020: nothing missing, ledger versions 10 + 20', async () => {
    await db.execAsync(MEMORY_SCHEMA);
    await ensureConsoleSchema(db);
    await applyChunkMigration(db, OPTS);
    await applyChunkMigration020(db, OPTS);
    const status = await chunkSchemaStatus(db);
    expect(status.hybridChunkSchemaMissing).toBe(false);
    expect(status.missing).toEqual([]);
    expect(status.ledgerVersions).toEqual([10, 20]);
    expect(status.consoleTables).toEqual({ migration_jobs: true, migration_backups: true });
    // Generation tables belong to controlled v022 — the chunk migrations do not create them.
    expect(status.generationTables).toEqual({ generation_citations: false, generation_jobs: false });
  });

  it('010 only: the 020 column + predicate index are reported missing (root cause)', async () => {
    await db.execAsync(MEMORY_SCHEMA);
    await applyChunkMigration(db, OPTS);
    const status = await chunkSchemaStatus(db);
    expect(status.hybridChunkSchemaMissing).toBe(true);
    expect(status.missing).toEqual(['knowledge_chunk_vector.project_id', 'idx_kcv_project_id']);
    expect(status.ledgerVersions).toEqual([10]);
  });

  it('generation tables flip to present once they exist', async () => {
    await db.execAsync(MEMORY_SCHEMA);
    await db.execAsync('CREATE TABLE IF NOT EXISTS generation_citations (id TEXT PRIMARY KEY)');
    await db.execAsync('CREATE TABLE IF NOT EXISTS generation_jobs (id TEXT PRIMARY KEY)');
    const status = await chunkSchemaStatus(db);
    expect(status.generationTables).toEqual({ generation_citations: true, generation_jobs: true });
    expect(status.hybridChunkSchemaMissing).toBe(true);
  });

  it('console tables flip independently of the chunk schema', async () => {
    await db.execAsync(MEMORY_SCHEMA);
    await ensureConsoleSchema(db);
    const status = await chunkSchemaStatus(db);
    expect(status.consoleTables).toEqual({ migration_jobs: true, migration_backups: true });
    expect(status.hybridChunkSchemaMissing).toBe(true);
  });
});