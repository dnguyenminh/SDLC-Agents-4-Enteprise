/**
 * BUG-SA4E-461 (found while capturing UG evidence, SA4E-459 wave D): with `kbRag.hybridSearchEnabled` on, a
 * database without the controlled chunk migration 010 (fresh SQLite install) failed mem_search with a raw
 * "no such table: knowledge_chunk" driver error from ContextPackager. The hybrid path now refuses up front with
 * the actionable HYBRID_CHUNK_SCHEMA_MISSING code, through the same envelope as every other hybrid refusal.
 */
import { describe, it, expect, afterEach } from 'vitest';
import type { SqliteAdapter } from '../../../../../database/adapters/SqliteAdapter.js';
import { MemoryEngine } from '../../core.js';
import { HybridSearchService, type EmbeddingSeam } from '../HybridSearchService.js';
import { HybridSearchError } from '../types.js';
import { DEFAULT_ACTIVE_MODEL } from '../../../vector/provenance.js';
import { deterministicVector, makeHybridDb, seedProject } from './hybrid-test-fixtures.js';
import { runHybridSearch } from '../../../dispatchers/search-hybrid.js';

const PROJ = 'proj-no-chunk';
const embedder: EmbeddingSeam = {
  generateEmbeddingDetailed: async () => ({ vector: deterministicVector(PROJ, 1), modelId: DEFAULT_ACTIVE_MODEL }),
};

/** A hybrid db whose chunk store was never installed (vector table first: it references knowledge_chunk). */
async function dbWithoutChunkSchema(): Promise<SqliteAdapter> {
  const db = await makeHybridDb();
  await seedProject(db, PROJ, [{ content: 'HNSW index decision for the KB vector store', summary: 'HNSW decision' }]);
  await db.execAsync('DROP TABLE IF EXISTS knowledge_chunk_vector');
  await db.execAsync('DROP TABLE IF EXISTS knowledge_chunk');
  return db;
}

describe('BUG-SA4E-461 — hybrid search without the chunk store', () => {
  let db: SqliteAdapter | undefined;
  afterEach(async () => { await db?.close?.(); db = undefined; });

  it('service refuses with HYBRID_CHUNK_SCHEMA_MISSING, never a raw driver error', async () => {
    db = await dbWithoutChunkSchema();
    const svc = new HybridSearchService({ db, engine: new MemoryEngine(db), embedder });
    const err = await svc.search({ query: 'HNSW', scopeCtx: { projectId: PROJ, userId: 'u1' } as never })
      .catch((e: unknown) => e);
    expect(err).toBeInstanceOf(HybridSearchError);
    expect((err as HybridSearchError).code).toBe('HYBRID_CHUNK_SCHEMA_MISSING');
    expect((err as Error).message).toMatch(/kb:chunk:migrate:apply/);
    expect((err as Error).message).not.toMatch(/no such table/i);
  });

  it('mem_search hybrid path returns the refusal envelope with the code', async () => {
    db = await dbWithoutChunkSchema();
    const out = JSON.parse(await runHybridSearch(new MemoryEngine(db), { projectId: PROJ, userId: 'u1' } as never,
      { query: 'HNSW' }, {} as never));
    expect(out.data).toBeNull();
    expect(out.error.code).toBe('HYBRID_CHUNK_SCHEMA_MISSING');
  });
});
