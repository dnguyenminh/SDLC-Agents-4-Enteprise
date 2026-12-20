/**
 * SA4E-461 BR-W2-16 — write-path stamp tests, PostgreSQL legs (TDD §5.8.1,
 * §7.8 — BR16-IT-1 stamp correctness + BR16-IT-2 fail-closed rollback).
 *
 * PostgreSQL: the TEST-STACK database (sa4e_db_test, compose project
 * `sa4e-test`, port 5433) — the fixture returns null when unreachable / 020
 * unapplied and the suite SKIPS WITH A REASON (SA4E-467 U-20 pattern — never
 * a silent pass). PROD (`sa4e_db`) is NEVER touched by this suite.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import type { TestContext } from 'vitest';
import { PostgresAdapter } from '../../../../database/adapters/PostgresAdapter.js';
import { GovernedChunkIngest } from '../GovernedChunkIngest.js';
import { AstBodyChunkSource, NoTreeProvider } from '../AstBodyChunkSource.js';
import { buildChunkStats } from '../../server/routes/kb-chunk-stats.js';
import { fakeEmbedder, inputFor } from './br16-stamp-fixtures.js';

const PG_SKIP_REASON =
  'the PostgreSQL test stack (sa4e_db_test @ localhost:5433, migration 020 applied) '
  + 'is not reachable — the stamp PG run is skipped, never silently passed';

describe('SA4E-461 BR16-IT-1/2 — write-path stamp (PostgreSQL test stack)', () => {
  let adapter: PostgresAdapter | null = null;
  let projectId = '';

  beforeAll(async () => {
    projectId = `proj-br16-pg-${Date.now().toString(36)}`;
    try {
      adapter = new PostgresAdapter({
        host: 'localhost', port: 5433, username: 'sa4e_user',
        password: 'sa4e_test_password', database: 'sa4e_db_test', ssl: false,
      });
      await adapter.connect();
      const rows = await adapter.allAsync<{ column_name: string }>(
        `SELECT column_name FROM information_schema.columns
          WHERE table_name = 'knowledge_chunk_vector' AND column_name = 'project_id'`,
      );
      if (rows.length === 0) { await adapter.disconnect(); adapter = null; }
    } catch {
      await adapter?.disconnect().catch(() => {});
      adapter = null;
    }
  }, 60_000);

  afterAll(async () => {
    if (!adapter) return;
    await adapter.runAsync(
      'DELETE FROM knowledge_chunk_vector WHERE chunk_id IN (SELECT id FROM knowledge_chunk WHERE project_id = ?)',
      [projectId],
    );
    await adapter.runAsync('DELETE FROM knowledge_chunk WHERE project_id = ?', [projectId]);
    await adapter.runAsync('DELETE FROM knowledge_entries WHERE project_id = ?', [projectId]);
    await adapter.disconnect();
  });

  /** Insert one entry row with the run-unique id (the MAX+1 fixture pattern). */
  async function insertEntry(db: PostgresAdapter): Promise<number> {
    const base = await db.getAsync<{ max: number }>(
      'SELECT COALESCE(MAX(id), 0) AS max FROM knowledge_entries');
    const entryId = Number(base?.max ?? 0) + 1;
    await db.runAsync(
      `INSERT INTO knowledge_entries (id, content, summary, type, tier, scope, project_id, user_id)
       VALUES (?, 'body', 'summary', 'DOCUMENT', 'WORKING', 'PROJECT', ?, 'br16-test')`,
      [entryId, projectId],
    );
    return entryId;
  }

  function ingestOver(db: PostgresAdapter): GovernedChunkIngest {
    return new GovernedChunkIngest(db, {
      embedder: fakeEmbedder(), source: new AstBodyChunkSource(new NoTreeProvider()),
    });
  }

  it('BR16-IT-1b: the governed ingest stamps every vector row on PG', async (ctx: TestContext) => {
    if (!adapter) ctx.skip(PG_SKIP_REASON);
    const db = adapter!;
    const entryId = await insertEntry(db);
    const result = await ingestOver(db).ingest(inputFor(entryId, projectId));
    expect(result.chunksCreated).toBe(2);
    expect(result.vectorsWritten).toBe(2);
    const stamped = await db.allAsync<{ project_id: string }>(
      `SELECT project_id FROM knowledge_chunk_vector
        WHERE chunk_id IN (SELECT id FROM knowledge_chunk WHERE entry_id = ?)`, [entryId],
    );
    expect(stamped).toHaveLength(2);
    for (const row of stamped) expect(row.project_id).toBe(projectId);
    const stats = await buildChunkStats(db, projectId);
    expect(stats.chunk_vectors).toBe(2);
  });

  it('BR16-IT-2b: the publish transaction rolls back on PG — 0 chunk + 0 vector rows', async (ctx: TestContext) => {
    if (!adapter) ctx.skip(PG_SKIP_REASON);
    const db = adapter!;
    const entryId = await insertEntry(db);
    await expect(ingestOver(db).ingest(inputFor(entryId, '')))
      .rejects.toMatchObject({ code: 'KB_CHUNK_PROJECT_ID_MISSING' });
    const chunks = await db.allAsync('SELECT id FROM knowledge_chunk WHERE entry_id = ?', [entryId]);
    const vectors = await db.allAsync(
      `SELECT chunk_id FROM knowledge_chunk_vector WHERE chunk_id IN
         (SELECT id FROM knowledge_chunk WHERE entry_id = ?)`, [entryId]);
    expect(chunks).toHaveLength(0);
    expect(vectors).toHaveLength(0);
  });
});
