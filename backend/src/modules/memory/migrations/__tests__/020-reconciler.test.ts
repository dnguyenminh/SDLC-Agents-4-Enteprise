/**
 * SA4E-461 Wave 2 UT — the reconciler version-20 states (TDD §4.4).
 *
 * Version 20 is CONTROLLED-ONLY and NOT installed on every environment yet:
 * the version-20 check is ABSENT-tolerant (boot stays healthy while 020 is
 * uninstalled) and fails LOUD on one-sided drift (ledger row without the
 * column, or column without the ledger row).
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { SqliteAdapter } from '../../../../database/adapters/SqliteAdapter.js';
import { applyChunkMigration } from '../010-add-knowledge-chunk.js';
import {
  applyChunkMigration020,
} from '../020-add-knowledge-chunk-project-id.js';
import { buildCanonicalVersion20Statements } from '../020-add-knowledge-chunk-project-id-ddl.js';
import { ChunkSchemaReconciler } from '../chunk/ChunkSchemaReconciler.js';
import { createAdapterSchemaReader } from '../chunk/ChunkSchemaReader.js';
import { computeChunkSchemaChecksum } from '../chunk/ChunkSchemaLedger.js';
import { seedChunkWithVector, BASE_SCHEMA, OPTS } from './020-test-fixtures.js';

describe('SA4E-461 UT — reconciler version-20 states (TDD §4.4)', () => {
  let db: SqliteAdapter;

  beforeEach(async () => {
    db = new SqliteAdapter(':memory:');
    await db.connect();
    await db.exec(BASE_SCHEMA);
    await applyChunkMigration(db, OPTS);
  });
  afterEach(async () => { await db.disconnect(); });

  const reconcile = () => new ChunkSchemaReconciler(createAdapterSchemaReader(db), 'sqlite').reconcile();

  it('UT-M020-06: v10 PASS + v20 ABSENT stays PASS — boot health while 020 uninstalled', async () => {
    const result = await reconcile();
    expect(result.verdict).toBe('PASS');
    expect(result.version20).toBe('ABSENT');
    expect(result.httpStatus).toBe(200);
  });

  it('UT-M020-07: v10 PASS + v20 APPLIED => version20 APPLIED', async () => {
    await seedChunkWithVector(db, 'proj-A', 101);
    await applyChunkMigration020(db, OPTS);
    const result = await reconcile();
    expect(result.verdict).toBe('PASS');
    expect(result.version20).toBe('APPLIED');
    expect(result.ledgerVersion20).toBe(20);
  });

  it('UT-M020-08: v20 ledger row WITHOUT the column => FAIL (drift)', async () => {
    await db.runAsync(
      `INSERT INTO kb_schema_ledger (version, name, applied_at, applied_by, backup_ref, statement_count, checksum)
       VALUES (20, 'add_knowledge_chunk_project_id', '2026-12-20T00:00:00.000Z', 'dev-agent', 'backup-020', 3, ?)`,
      [computeChunkSchemaChecksum(buildCanonicalVersion20Statements('sqlite'))],
    );
    const result = await reconcile();
    expect(result.verdict).toBe('FAIL');
    expect(result.reasonCode).toBe('KB_CHUNK_SCHEMA_MISMATCH');
    expect(result.version20).toBe('MISMATCH');
    expect(result.httpStatus).toBe(503);
  });

  it('UT-M020-09: the column WITHOUT the v20 ledger row => FAIL (drift)', async () => {
    await seedChunkWithVector(db, 'proj-A', 101);
    await applyChunkMigration020(db, OPTS);
    await db.runAsync('DELETE FROM kb_schema_ledger WHERE version = 20');
    const result = await reconcile();
    expect(result.verdict).toBe('FAIL');
    expect(result.reasonCode).toBe('KB_CHUNK_SCHEMA_MISMATCH');
    expect(result.version20).toBe('MISMATCH');
  });
});
