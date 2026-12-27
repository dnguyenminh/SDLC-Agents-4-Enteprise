/**
 * SA4E-461 BR-W2-16 — write-path stamp tests, SQLite legs (TDD §5.8.1, §7.8).
 *
 * BR16-IT-1: stamp correctness — a governed ingest (1 entry / 2 chunks)
 *   leaves EVERY vector row with the trusted `project_id`; the kb-chunk-stats
 *   counters show `chunk_vectors` and the drift detector
 *   `vector_rows_missing_project = 0`.
 * BR16-IT-2: fail-closed — a missing upstream `project_id` throws
 *   `KB_CHUNK_PROJECT_ID_MISSING` and the publish transaction rolls back
 *   (0 chunk rows + 0 vector rows — the REAL transaction of the production
 *   SQLite adapter, `SqliteWasmAdapter`).
 *
 * The PostgreSQL legs live in `BR16-write-path-stamp-pg.test.ts` (the TEST
 * STACK — sa4e_db_test, skip-guarded). PROD is NEVER touched by this suite.
 */
import { describe, it, expect } from 'vitest';
import { SqliteWasmAdapter } from '../../../../database/adapters/wasm/SqliteWasmAdapter.js';
import { MEMORY_SCHEMA } from '../../schema/index.js';
import { SQLITE_CHUNK_SCHEMA_STATEMENTS } from '../../migrations/010-add-knowledge-chunk-ddl.js';
import { applyChunkMigration020 } from '../../migrations/020-add-knowledge-chunk-project-id.js';
import { GovernedChunkIngest } from '../GovernedChunkIngest.js';
import { AstBodyChunkSource, NoTreeProvider } from '../AstBodyChunkSource.js';
import { ChunkVectorWriter } from '../../vector/chunk/ChunkVectorWriter.js';
import { buildChunkStats, buildChunkHealth } from '../../server/routes/kb-chunk-stats.js';
import { ActorResolver } from '../../security/ActorResolver.js';
import { DEFAULT_ACTIVE_MODEL } from '../../vector/provenance.js';
import { makeHybridDb } from '../../engine/hybrid/__tests__/hybrid-test-fixtures.js';
import { fakeEmbedder, inputFor } from './br16-stamp-fixtures.js';

const resolver = new ActorResolver();

describe('SA4E-461 BR16-IT-1 — write-path stamp (SQLite)', () => {
  it('stamps every vector row + the stats counters (1 entry / 2 chunks)', async () => {
    const db = await makeHybridDb();
    await db.runAsync(
      `INSERT INTO knowledge_entries (id, content, summary, type, scope, project_id)
       VALUES (1, 'body', 'summary', 'DOCUMENT', 'PROJECT', ?)`, ['proj-br16-sqlite'],
    );
    const ingest = new GovernedChunkIngest(db, {
      embedder: fakeEmbedder(), source: new AstBodyChunkSource(new NoTreeProvider()),
    });
    const result = await ingest.ingest(inputFor(1, 'proj-br16-sqlite'));
    expect(result.chunksCreated).toBe(2);
    expect(result.vectorsWritten).toBe(2);

    const stamped = await db.allAsync<{ project_id: string }>(
      'SELECT project_id FROM knowledge_chunk_vector',
    );
    expect(stamped).toHaveLength(2);
    for (const row of stamped) expect(row.project_id).toBe('proj-br16-sqlite');

    const stats = await buildChunkStats(db, 'proj-br16-sqlite');
    expect(stats.chunk_vectors).toBe(2);
    const health = await buildChunkHealth(db);
    expect(health.counters.vector_rows_missing_project).toBe(0);
    await db.disconnect();
  });

  it('the drift detector counts a NULL-stamped row (SQLite cannot enforce NOT NULL)', async () => {
    const db = await makeHybridDb();
    await db.runAsync(
      `INSERT INTO knowledge_entries (id, content, summary, type, scope, project_id)
       VALUES (1, 'body', 'summary', 'DOCUMENT', 'PROJECT', 'proj-br16-drift')`,
    );
    await db.runAsync(
      `INSERT INTO knowledge_chunk
         (id, entry_id, source_file_path, heading_path, chunk_index, token_count,
          content_hash, type, tier, scope, project_id, actor, actor_source, trust_tier, body)
       VALUES (1, 1, 'drift.md', '', 0, 10, ?, 'DOCUMENT', 'WORKING', 'PROJECT',
               'proj-br16-drift', 'tester', 'explicit', 'trusted', 'body')`, ['b'.repeat(64)],
    );
    await db.runAsync(
      `INSERT INTO knowledge_chunk_vector
         (chunk_id, embedding, model, dimensions, content_hash, backend_kind,
          needs_reindex, provenance_source, provenance_confidence, actor, actor_source)
       VALUES (1, x'00', ?, 384, ?, 'onnx', 0, 'chunk_ingest', 'verified_recompute', 'tester', 'explicit')`,
      [DEFAULT_ACTIVE_MODEL, 'c'.repeat(64)],
    );
    const health = await buildChunkHealth(db);
    expect(health.counters.vector_rows_missing_project).toBe(1);
    await db.disconnect();
  });
});

describe('SA4E-461 BR16-IT-2 — fail-closed KB_CHUNK_PROJECT_ID_MISSING', () => {
  it('UT: writeBatch refuses an empty/whitespace projectId BEFORE any write', async () => {
    const db = await makeHybridDb();
    const writer = new ChunkVectorWriter(db);
    const row = {
      chunkId: 1, contentHash: 'a'.repeat(64), projectId: '',
      embedding: { vector: new Array(384).fill(0.1), modelId: DEFAULT_ACTIVE_MODEL },
    };
    await expect(writer.writeBatch([row], resolver.resolve('br16')))
      .rejects.toMatchObject({ code: 'KB_CHUNK_PROJECT_ID_MISSING' });
    await expect(writer.writeBatch([{ ...row, projectId: '   ' }], resolver.resolve('br16')))
      .rejects.toMatchObject({ code: 'KB_CHUNK_PROJECT_ID_MISSING' });
    const vectors = await db.allAsync('SELECT chunk_id FROM knowledge_chunk_vector');
    expect(vectors).toHaveLength(0);
    await db.disconnect();
  });

  it('IT: the publish transaction rolls back — 0 chunk rows + 0 vector rows (wasm SQLite)', async () => {
    const db = new SqliteWasmAdapter(':memory:');
    await db.connect();
    await db.execAsync(MEMORY_SCHEMA);
    for (const statement of SQLITE_CHUNK_SCHEMA_STATEMENTS) await db.execAsync(statement);
    await applyChunkMigration020(db, { appliedBy: 'br16-test', backupRef: 'br16-backup' });
    await db.runAsync(
      `INSERT INTO knowledge_entries (id, content, summary, type, scope, project_id)
       VALUES (1, 'body', 'summary', 'DOCUMENT', 'PROJECT', 'proj-br16-rb')`,
    );
    const ingest = new GovernedChunkIngest(db, {
      embedder: fakeEmbedder(), source: new AstBodyChunkSource(new NoTreeProvider()),
    });
    await expect(ingest.ingest(inputFor(1, '')))
      .rejects.toMatchObject({ code: 'KB_CHUNK_PROJECT_ID_MISSING' });
    const chunks = await db.allAsync('SELECT id FROM knowledge_chunk');
    const vectors = await db.allAsync('SELECT chunk_id FROM knowledge_chunk_vector');
    expect(chunks).toHaveLength(0);
    expect(vectors).toHaveLength(0);
    await db.disconnect();
  });
});
