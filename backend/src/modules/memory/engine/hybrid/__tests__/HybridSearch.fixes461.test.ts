/**
 * SA4E-461 — degrade on a failed query embedding, foreign model-space vectors
 * skipped EXPLICITLY, and the source label of the MATCHING chunk.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import type { SqliteAdapter } from '../../../../../database/adapters/SqliteAdapter.js';
import { MemoryEngine } from '../../core.js';
import { HybridSearchService } from '../HybridSearchService.js';
import { ContextPackager } from '../ContextPackager.js';
import { VectorLeg } from '../legs/VectorLeg.js';
import type { HybridResult } from '../types.js';
import { deterministicVector, makeHybridDb, seedProject } from './hybrid-test-fixtures.js';

const PROJECT = 'proj-461-fix';

describe('SA4E-461 fixes — hybrid retrieval', () => {
  let db: SqliteAdapter;

  beforeEach(async () => {
    db = await makeHybridDb();
    await seedProject(db, PROJECT, [
      { content: 'hybrid retrieval pipeline design', summary: 'hybrid design' },
      { content: 'vector leg cosine similarity notes', summary: 'vector notes' },
    ]);
  });
  afterEach(async () => { await db.disconnect(); });

  it('UT-461-DEG-01: an embedder that throws degrades to lexical-only with a reason', async () => {
    const service = new HybridSearchService({
      db, engine: new MemoryEngine(db),
      embedder: { generateEmbeddingDetailed: async () => { throw new Error('onnx runtime crashed'); } },
    });
    const result = await service.search({
      query: 'hybrid retrieval', scopeCtx: { userId: 'tester', projectId: PROJECT }, limit: 10,
    });
    expect(result.degraded).toBe(true);
    expect(result.degrade_reason).toContain('query embedding failed');
    expect(result.degrade_reason).toContain('onnx runtime crashed');
    expect(result.results.length).toBeGreaterThan(0); // the lexical leg still answers
  });

  it('UT-461-VL-01: vectors of another model/dimension are skipped and counted', async () => {
    await db.runAsync(`UPDATE knowledge_chunk_vector SET model = 'other-model' WHERE chunk_id = 1`);
    const result = await new VectorLeg(db).search(deterministicVector(PROJECT, 0), PROJECT, 10);
    expect(result.skippedVectors).toBe(1);
    expect(result.rankedEntryIds).toHaveLength(1);
  });

  it('UT-461-VL-02: an entry with two chunks is ranked once, with its BEST chunk', async () => {
    const entryId = Number((await db.getAsync<{ entry_id: number }>(
      'SELECT entry_id FROM knowledge_chunk WHERE id = 1'))?.entry_id);
    await db.runAsync(
      `INSERT INTO knowledge_chunk
         (id, entry_id, source_file_path, page, heading_path, chunk_index, token_count,
          content_hash, type, tier, scope, project_id, actor, actor_source, trust_tier, body)
       SELECT 99, entry_id, source_file_path, NULL, 'Second chunk', 1, 10,
              content_hash, type, tier, scope, project_id, actor, actor_source, trust_tier, 'second body'
         FROM knowledge_chunk WHERE id = 1`);
    const vector = Buffer.from(new Float32Array(deterministicVector(PROJECT, 0)).buffer);
    await db.runAsync(
      `INSERT INTO knowledge_chunk_vector
         (chunk_id, embedding, model, dimensions, content_hash, backend_kind, needs_reindex,
          provenance_source, provenance_confidence, actor, actor_source, project_id)
       SELECT 99, ?, model, dimensions, content_hash, backend_kind, 0,
              provenance_source, provenance_confidence, actor, actor_source, project_id
         FROM knowledge_chunk_vector WHERE chunk_id = 1`, [vector]);
    const result = await new VectorLeg(db).search(deterministicVector(PROJECT, 0), PROJECT, 10);
    expect(result.rankedEntryIds.filter((id) => id === entryId)).toHaveLength(1);
    expect(result.bestChunks?.get(entryId)).toBeDefined();
  });

  it('UT-461-CP-01: the source label uses the MATCHING chunk, not the first one', async () => {
    const first = await db.getAsync<{ entry_id: number }>('SELECT entry_id FROM knowledge_chunk WHERE id = 1');
    await db.runAsync(
      `INSERT INTO knowledge_chunk
         (id, entry_id, source_file_path, page, heading_path, chunk_index, token_count,
          content_hash, type, tier, scope, project_id, actor, actor_source, trust_tier, body)
       SELECT 99, entry_id, source_file_path, NULL, 'Matching section', 1, 10,
              content_hash, type, tier, scope, project_id, actor, actor_source, trust_tier, 'second body'
         FROM knowledge_chunk WHERE id = 1`);
    const entry = await db.getAsync<HybridResult['entry']>(
      'SELECT * FROM knowledge_entries WHERE id = ?', [first!.entry_id]);
    const result: HybridResult = {
      entry: entry!, score: 1, matchType: 'hybrid-rrf', contributing: [], matchedChunkId: 99,
    };
    const packaged = await new ContextPackager(db).package([result], 10_000);
    expect(packaged.segments[0].source.chunk_id).toBe(99);
    expect(packaged.segments[0].source.page_or_heading).toBe('Matching section');
    const unmatched = await new ContextPackager(db).package([{ ...result, matchedChunkId: undefined }], 10_000);
    expect(unmatched.segments[0].source.chunk_id).toBe(1); // lexical-only hit: first chunk
  });
});
