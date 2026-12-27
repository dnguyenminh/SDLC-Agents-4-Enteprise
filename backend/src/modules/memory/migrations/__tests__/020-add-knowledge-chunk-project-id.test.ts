/**
 * SA4E-461 Wave 2 UT — migration 020 `add_knowledge_chunk_project_id`
 * (TDD §4.1–§4.4, DPG §4).
 *
 * Covers: apply (column + index + ledger row 20 + backfill), idempotency
 * (re-run converges — COM-3), fail-LOUD backfill (F-7 post-check),
 * prerequisite refusal and the F-7 timeout guard. The reconciler states
 * (APPLIED / ABSENT / MISMATCH) live in `020-reconciler.test.ts`.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { SqliteAdapter } from '../../../../database/adapters/SqliteAdapter.js';
import { applyChunkMigration } from '../010-add-knowledge-chunk.js';
import {
  applyChunkMigration020, KbChunkMigrationError,
} from '../020-add-knowledge-chunk-project-id.js';
import {
  CHUNK_VECTOR_PROJECT_VERSION, CHUNK_VECTOR_PROJECT_NAME,
  buildCanonicalVersion20Statements,
} from '../020-add-knowledge-chunk-project-id-ddl.js';
import { computeChunkSchemaChecksum } from '../chunk/ChunkSchemaLedger.js';
import { BASE_SCHEMA, OPTS, seedChunkWithVector } from './020-test-fixtures.js';

describe('SA4E-461 UT — migration 020 (add_knowledge_chunk_project_id)', () => {
  let db: SqliteAdapter;

  beforeEach(async () => {
    db = new SqliteAdapter(':memory:');
    await db.connect();
    await db.exec(BASE_SCHEMA);
    await applyChunkMigration(db, OPTS); // version 010 first (prerequisite)
  });
  afterEach(async () => { await db.disconnect(); });

  it('UT-M020-01: apply adds the column, the index, the ledger row and backfills', async () => {
    await seedChunkWithVector(db, 'proj-A', 101);
    const result = await applyChunkMigration020(db, OPTS);

    expect(result.version).toBe(CHUNK_VECTOR_PROJECT_VERSION);
    expect(result.nullRowsAfterApply).toBe(0);
    expect(await columnExists(db, 'knowledge_chunk_vector', 'project_id')).toBe(true);
    expect(await indexExists(db, 'idx_kcv_project_id')).toBe(true);
    const row = await db.getAsync<{ project_id: string }>(
      'SELECT project_id FROM knowledge_chunk_vector WHERE chunk_id = 1',
    );
    expect(row?.project_id).toBe('proj-A');

    const ledger = await db.getAsync<Record<string, unknown>>(
      'SELECT * FROM kb_schema_ledger WHERE version = 20',
    );
    expect(ledger).not.toBeNull();
    expect(ledger!.name).toBe(CHUNK_VECTOR_PROJECT_NAME);
    expect(ledger!.applied_by).toBe('dev-agent');
    expect(ledger!.backup_ref).toBe('backup-020');
    expect(ledger!.statement_count).toBe(buildCanonicalVersion20Statements('sqlite').length);
    expect(ledger!.checksum).toBe(computeChunkSchemaChecksum(buildCanonicalVersion20Statements('sqlite')));
  });

  it('UT-M020-02: re-running the apply converges (idempotent — COM-3)', async () => {
    await seedChunkWithVector(db, 'proj-A', 101);
    await applyChunkMigration020(db, OPTS);
    const second = await applyChunkMigration020(db, OPTS);

    // The ADD COLUMN statement is column-probe filtered on the re-run.
    expect(second.statementsExecuted).toBeLessThan(
      buildCanonicalVersion20Statements('sqlite').length,
    );
    expect(second.statementsSkipped.length).toBeGreaterThan(0);
    expect(second.nullRowsAfterApply).toBe(0);
    const ledgers = await db.allAsync('SELECT version FROM kb_schema_ledger WHERE version = 20');
    expect(ledgers.length).toBe(1); // one row per controlled version
  });

  it('UT-M020-03: FAIL LOUD — an un-backfillable row refuses the version (F-7)', async () => {
    // Orphan vector row (chunk_id without an owning chunk). The shipped
    // sqlite-persistence enables FK, so the guard is exercised the same way
    // an uncontrolled/manual DDL state arises: FK temporarily off. The
    // backfill cannot stamp the orphan => NULL remains => the post-check
    // fails LOUD with KB_CHUNK_BACKFILL_INCOMPLETE (no silent NULL path).
    await db.exec('PRAGMA foreign_keys = OFF');
    try {
      await db.exec(`
        INSERT INTO knowledge_chunk_vector
          (chunk_id, embedding, model, dimensions, content_hash, backend_kind,
           needs_reindex, provenance_source, provenance_confidence, actor, actor_source)
        VALUES (999, x'00', 'm', 384, '${'a'.repeat(64)}', 'onnx', 0,
                'chunk_ingest', 'verified_recompute', 'tester', 'explicit')
      `);
    } finally {
      await db.exec('PRAGMA foreign_keys = ON');
    }
    await expect(applyChunkMigration020(db, OPTS)).rejects.toMatchObject({
      code: 'KB_CHUNK_BACKFILL_INCOMPLETE',
    });
    // The ledger row was NOT written — the version never claimed success.
    const ledger = await db.getAsync('SELECT version FROM kb_schema_ledger WHERE version = 20');
    expect(ledger).toBeUndefined();
  });

  it('UT-M020-04: prerequisite refusal — version 010 table missing', async () => {
    const bare = new SqliteAdapter(':memory:');
    await bare.connect();
    await bare.exec(BASE_SCHEMA);
    await expect(applyChunkMigration020(bare, OPTS)).rejects.toBeInstanceOf(KbChunkMigrationError);
    await expect(applyChunkMigration020(bare, OPTS)).rejects.toMatchObject({
      code: 'KB_CHUNK_PREREQUISITE_MISSING',
    });
    await bare.disconnect();
  });

  it('UT-M020-05: the F-7 timeout guard aborts a hung apply (APPLY_TIMEOUT)', async () => {
    // A stub adapter whose transaction never settles — the timeout guard must
    // abort and report instead of hanging the CLI forever (DPG §4.6).
    const hanging = {
      getEngine: () => 'sqlite',
      allAsync: async (sql: string) => {
        if (sql.includes('sqlite_master')) return [{ name: 'knowledge_chunk_vector' }];
        return []; // PRAGMA table_info => column absent => every statement runs
      },
      transactionAsync: () => new Promise<never>(() => {}), // never settles
    } as unknown as SqliteAdapter;
    await expect(applyChunkMigration020(hanging, { ...OPTS, timeoutMs: 20 }))
      .rejects.toMatchObject({ code: 'KB_CHUNK_APPLY_TIMEOUT' });
  });
});

/** Does the column exist? (PRAGMA probe) */
async function columnExists(db: SqliteAdapter, table: string, column: string): Promise<boolean> {
  const rows = await db.allAsync<{ name: string }>(`PRAGMA table_info('${table}')`);
  return rows.some((r) => r.name === column);
}

/** Does the index exist? (sqlite_master probe) */
async function indexExists(db: SqliteAdapter, index: string): Promise<boolean> {
  const rows = await db.allAsync<{ name: string }>(
    `SELECT name FROM sqlite_master WHERE type = 'index' AND name = ?`, [index],
  );
  return rows.length > 0;
}
