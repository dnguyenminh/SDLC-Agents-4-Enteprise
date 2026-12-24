/**
 * SA4E-460 — idempotent chunk re-ingest on PostgreSQL (TEST-STACK only:
 * sa4e_db_test @ localhost:5433; PROD `sa4e_db` is never touched). The suite
 * SKIPS WITH A REASON when the stack is unreachable — never a silent pass.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import type { TestContext } from 'vitest';
import { PostgresAdapter } from '../../../../database/adapters/PostgresAdapter.js';
import { GovernedChunkIngest } from '../GovernedChunkIngest.js';
import { AstBodyChunkSource, NoTreeProvider } from '../AstBodyChunkSource.js';
import { fakeEmbedder, inputFor } from './br16-stamp-fixtures.js';

const PG_SKIP_REASON =
  'the PostgreSQL test stack (sa4e_db_test @ localhost:5433, migration 020 applied) '
  + 'is not reachable — the chunk-ingest PG run is skipped, never silently passed';

describe('SA4E-460 — chunk re-ingest is idempotent (PostgreSQL test stack)', () => {
  let adapter: PostgresAdapter | null = null;
  let projectId = '';

  beforeAll(async () => {
    projectId = `proj-460-pg-${Date.now().toString(36)}`;
    try {
      adapter = new PostgresAdapter({
        host: 'localhost', port: 5433, username: 'sa4e_user',
        password: 'sa4e_test_password', database: 'sa4e_db_test', ssl: false,
      });
      await adapter.connect();
      const rows = await adapter.allAsync<{ column_name: string }>(
        `SELECT column_name FROM information_schema.columns
          WHERE table_name = 'knowledge_chunk_vector' AND column_name = 'project_id'`);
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
      [projectId]);
    await adapter.runAsync('DELETE FROM knowledge_chunk WHERE project_id = ?', [projectId]);
    await adapter.runAsync('DELETE FROM knowledge_entries WHERE project_id = ?', [projectId]);
    await adapter.disconnect();
  });

  it('IT-460-PG-01: ingesting the same entry twice keeps 2 chunks + 2 vectors', async (ctx: TestContext) => {
    if (!adapter) ctx.skip(PG_SKIP_REASON);
    const db = adapter!;
    const base = await db.getAsync<{ max: number }>('SELECT COALESCE(MAX(id), 0) AS max FROM knowledge_entries');
    const entryId = Number(base?.max ?? 0) + 1;
    await db.runAsync(
      `INSERT INTO knowledge_entries (id, content, summary, type, tier, scope, project_id, user_id)
       VALUES (?, 'body', 'summary', 'DOCUMENT', 'WORKING', 'PROJECT', ?, 'it-460')`, [entryId, projectId]);
    const ingest = new GovernedChunkIngest(db, {
      embedder: fakeEmbedder(), source: new AstBodyChunkSource(new NoTreeProvider()),
    });
    await ingest.ingest(inputFor(entryId, projectId));
    await ingest.ingest(inputFor(entryId, projectId));
    const chunks = await db.getAsync<{ n: string }>('SELECT COUNT(*) AS n FROM knowledge_chunk WHERE entry_id = ?', [entryId]);
    const vectors = await db.getAsync<{ n: string }>(
      'SELECT COUNT(*) AS n FROM knowledge_chunk_vector WHERE chunk_id IN (SELECT id FROM knowledge_chunk WHERE entry_id = ?)', [entryId]);
    expect(Number(chunks?.n)).toBe(2);
    expect(Number(vectors?.n)).toBe(2);
  });
});
