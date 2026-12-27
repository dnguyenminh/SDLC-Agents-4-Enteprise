/**
 * SA4E-461 Wave 2 — HybridSearchService integration tests (SQLite, real
 * legs + real fusion + real filters — only the embedder is a stub).
 *
 * Covers: the full flow on a seeded corpus, the PROJECT_CONTEXT_REQUIRED
 * gate (IC-52), the query-embed guard refusals (IC-41), the vector-leg
 * degrade WITH the degraded flag (IC-55), project isolation end-to-end
 * (AC2.6) and packaged context with source labels (IC-48).
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import type { SqliteAdapter } from '../../../../../database/adapters/SqliteAdapter.js';
import { MemoryEngine } from '../../core.js';
import { HybridSearchService, type EmbeddingSeam } from '../HybridSearchService.js';
import { HybridSearchError } from '../types.js';
import { DEFAULT_ACTIVE_MODEL, HASH_BACKEND_MODEL } from '../../../vector/provenance.js';
import { EMBEDDING_DIMENSIONS } from '../../../vector/bytea-to-vector.js';
import { deterministicVector, makeHybridDb, seedProject } from './hybrid-test-fixtures.js';

const PROA = 'proj-svc-a';
const PROB = 'proj-svc-b';

/** A stub embedder producing deterministic index-space vectors. */
function stubEmbedder(projectId: string): EmbeddingSeam {
  return {
    generateEmbeddingDetailed: async (text: string) => ({
      vector: deterministicVector(projectId, text.length % 5), modelId: DEFAULT_ACTIVE_MODEL,
    }),
  };
}

describe('SA4E-461 IT — HybridSearchService (SQLite)', () => {
  let db: SqliteAdapter;
  let engine: MemoryEngine;

  beforeEach(async () => {
    db = await makeHybridDb();
    engine = new MemoryEngine(db);
    await seedProject(db, PROA, [
      { content: 'the hybrid retrieval pipeline design', summary: 'hybrid design' },
      { content: 'vector leg cosine similarity notes', summary: 'vector notes' },
      { content: 'graph leg ranking tie-break', summary: 'graph ranking' },
    ]);
    await seedProject(db, PROB, [
      { content: 'the hybrid retrieval pipeline in project B', summary: 'hybrid B' },
    ]);
  });
  afterEach(async () => { await db.disconnect(); });

  const service = (projectId: string) => new HybridSearchService({
    db, engine, embedder: stubEmbedder(projectId),
  });

  it('UT-HSS-01: full flow — ranked results, no degrade, no leg errors', async () => {
    const result = await service(PROA).search({
      query: 'hybrid retrieval', scopeCtx: { userId: 'tester', projectId: PROA }, limit: 10,
    });
    expect(result.degraded).toBe(false);
    expect(result.degrade_reason).toBeNull();
    expect(result.leg_errors).toEqual([]);
    expect(result.results.length).toBeGreaterThan(0);
    for (const r of result.results) expect(r.matchType).toBe('hybrid-rrf');
  });

  it('UT-HSS-02: PROJECT_CONTEXT_REQUIRED — caller error, not an empty set (IC-52)', async () => {
    await expect(service(PROA).search({
      query: 'hybrid', scopeCtx: { userId: 'tester', projectId: '' },
    })).rejects.toMatchObject({
      code: 'PROJECT_CONTEXT_REQUIRED',
      name: 'HybridSearchError',
    });
    await expect(service(PROA).search({
      query: 'hybrid', scopeCtx: undefined as never,
    })).rejects.toBeInstanceOf(HybridSearchError);
  });

  it('UT-HSS-03: the embed guard refuses a hash-fallback model (IC-41/AC2.2)', async () => {
    const hashEmbedder: EmbeddingSeam = {
      generateEmbeddingDetailed: async () => ({
        vector: new Array<number>(EMBEDDING_DIMENSIONS).fill(0.1), modelId: HASH_BACKEND_MODEL,
      }),
    };
    const svc = new HybridSearchService({ db, engine, embedder: hashEmbedder });
    await expect(svc.search({
      query: 'hybrid', scopeCtx: { userId: 'tester', projectId: PROA },
    })).rejects.toMatchObject({ code: 'EMBEDDING_MODEL_MISMATCH' });
  });

  it('UT-HSS-04: the embed guard refuses a wrong dimension (IC-41)', async () => {
    const badEmbedder: EmbeddingSeam = {
      generateEmbeddingDetailed: async () => ({ vector: [0.1, 0.2], modelId: DEFAULT_ACTIVE_MODEL }),
    };
    const svc = new HybridSearchService({ db, engine, embedder: badEmbedder });
    await expect(svc.search({
      query: 'hybrid', scopeCtx: { userId: 'tester', projectId: PROA },
    })).rejects.toMatchObject({ code: 'EMBEDDING_DIMENSION_MISMATCH' });
  });

  it('UT-HSS-05: vector-leg failure degrades WITH the flag (IC-55/AC2.10)', async () => {
    // Break the vector corpus: the VectorLeg query throws => the service
    // degrades to the remaining legs and flags degraded: true.
    await db.exec('DROP TABLE knowledge_chunk_vector');
    const result = await service(PROA).search({
      query: 'hybrid retrieval', scopeCtx: { userId: 'tester', projectId: PROA }, limit: 10,
    });
    expect(result.degraded).toBe(true);
    expect(result.degrade_reason).toBeTruthy();
    expect(result.results.length).toBeGreaterThan(0); // lexical-only still works
  });

  it('UT-HSS-06: project isolation end-to-end — zero cross-tenant results (AC2.6)', async () => {
    const result = await service(PROA).search({
      query: 'hybrid retrieval', scopeCtx: { userId: 'tester', projectId: PROA }, limit: 50,
    });
    const bIds = (await db.allAsync<{ id: number }>(
      'SELECT id FROM knowledge_entries WHERE project_id = ?', [PROB],
    )).map((r) => r.id);
    for (const r of result.results) expect(bIds).not.toContain(r.entry.id);
    for (const r of result.results) expect(r.entry.project_id).toBe(PROA);
  });

  it('UT-HSS-07: packaged context with source labels (IC-48)', async () => {
    const result = await service(PROA).search({
      query: 'hybrid retrieval', scopeCtx: { userId: 'tester', projectId: PROA },
      limit: 5, budgetTokens: 500,
    });
    expect(result.packaged).not.toBeNull();
    const packaged = result.packaged!;
    for (const segment of packaged.segments) {
      expect(segment.source.source_file).toBeTruthy();
      expect(segment.source.chunk_id).toBeTypeOf('number');
    }
  });

  it('UT-HSS-08: valid zero-result (empty corpus in the project) is NOT an error', async () => {
    const emptyProject = 'proj-svc-empty';
    const result = await service(emptyProject).search({
      query: 'anything', scopeCtx: { userId: 'tester', projectId: emptyProject }, limit: 10,
    });
    expect(result.results).toEqual([]);
    expect(result.degraded).toBe(false);
  });
});
