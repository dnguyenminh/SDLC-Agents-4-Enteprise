/**
 * SA4E-460 — idempotent chunk re-ingest on PostgreSQL (isolated schema on the UAT/test PostgreSQL,
 * dropped after the run; PROD `sa4e_db` is never touched). The suite SKIPS WITH A REASON only when no PG
 * target is configured — never a silent pass.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import type { TestContext } from 'vitest';
import type { PostgresAdapter } from '../../../../database/adapters/PostgresAdapter.js';
import { setupHybridPg, type HybridPgHarness } from '../../engine/hybrid/__tests__/hybrid-pg-isolated-schema.js';
import { GovernedChunkIngest } from '../GovernedChunkIngest.js';
import { AstBodyChunkSource, NoTreeProvider } from '../AstBodyChunkSource.js';
import { fakeEmbedder, inputFor } from './br16-stamp-fixtures.js';

const PG_SKIP_REASON =
  'no PostgreSQL target configured (TEST_PG_URL / DATABASE_URL / UAT credential store) '
  + '— the chunk-ingest PG run is skipped, never silently passed';

describe('SA4E-460 — chunk re-ingest is idempotent (PostgreSQL, isolated schema)', () => {
  let adapter: PostgresAdapter | null = null;
  let projectId = '';

  let harness: HybridPgHarness | null = null;
  beforeAll(async () => {
    projectId = `proj-460-pg-${Date.now().toString(36)}`;
    // SA4E-459 wave D: isolated schema on the UAT/test PG (memory schema + 010/020), dropped CASCADE after.
    const h = await setupHybridPg();
    if ('skipReason' in h) return;
    harness = h;
    adapter = h.adapter;
  }, 60_000);
  afterAll(async () => { await harness?.cleanup(); });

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
