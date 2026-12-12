/**
 * SA4E-411 DEV-FIX-1 / SA4E-415 — cosine dimension/alignment safety and
 * bidirectional graph traversal (TA-REVIEW-A 415 B1/B2 + N1/N2).
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import type { SqliteAdapter } from '../../../database/adapters/SqliteAdapter.js';
import { cosineSimilarity } from '../retrieval-types.js';
import { bfsGraph } from '../graph-traversal.js';
import { SnapshotRetrievalService } from '../snapshot-retrieval.js';
import { makeRetrievalDb, float32Buf, P } from './retrieval-fixtures.js';

describe('SA4E-415 fix B1 — cosine is exact or fails loudly', () => {
  it('throws EMBEDDING_DIMENSION_MISMATCH instead of silently truncating', () => {
    expect(() => cosineSimilarity(float32Buf([1, 0, 0, 0]), float32Buf([1, 0]))).toThrow(/EMBEDDING_DIMENSION_MISMATCH/);
  });

  it('handles Buffers whose byteOffset is not 4-aligned (pooled Buffers)', () => {
    const pad = Buffer.alloc(17);
    float32Buf([1, 2, 3, 4]).copy(pad, 1); // vector starts at byteOffset 1 of the backing store
    const unaligned = pad.subarray(1, 17);
    expect(unaligned.byteOffset % 4).not.toBe(0);
    expect(cosineSimilarity(unaligned, float32Buf([1, 2, 3, 4]))).toBeCloseTo(1, 6);
  });

  it('rejects byteLength that is not a multiple of 4', () => {
    expect(() => cosineSimilarity(Buffer.alloc(6), Buffer.alloc(6))).toThrow(/EMBEDDING_DIMENSION_MISMATCH/);
  });

  describe('vectorSearch', () => {
    let adapter: SqliteAdapter;
    let svc: SnapshotRetrievalService;
    beforeEach(async () => {
      adapter = await makeRetrievalDb();
      svc = new SnapshotRetrievalService(adapter as any);
    });
    afterEach(async () => { if (adapter.isConnected()) await adapter.disconnect(); });

    it('throws when the query vector does not match embedding_set.dimensions', async () => {
      await expect(svc.vectorSearch('S1', 'local-minilm', '1.0', float32Buf([1, 0]))).rejects.toThrow(/EMBEDDING_DIMENSION_MISMATCH/);
    });

    it('skips (not truncates) a stored vector with the wrong size and still ranks the rest', async () => {
      adapter.exec(`INSERT INTO code_embedding (project_id, embedding_set_id, chunk_id, embedding)
        VALUES ('${P}', 'es1', 'ch2', X'0000803F0000')`); // 6 bytes: corrupt
      const hits = await svc.vectorSearch('S1', 'local-minilm', '1.0', float32Buf([1, 0, 0, 0]));
      expect(hits.map((h) => h.chunkId)).toEqual(['ch1']);
    });
  });
});

describe('SA4E-415 fix B2 — graph traversal follows both directions', () => {
  let adapter: SqliteAdapter;
  beforeEach(async () => {
    adapter = await makeRetrievalDb();
    adapter.exec(`
      INSERT INTO code_symbol (id, project_id, snapshot_id, sfr_id, name, kind, start_line, end_line)
        VALUES ('symCaller', '${P}', 'S1', 'f4', 'handleRequest', 'function', 20, 30);
      INSERT INTO symbol_relationship (id, project_id, snapshot_id, from_symbol_id, to_symbol_id, kind)
        VALUES ('relIn', '${P}', 'S1', 'symCaller', 'symAuth', 'CALLS'),
               ('relDangling', '${P}', 'S1', 'symAuth', NULL, 'CALLS');`);
  });
  afterEach(async () => { if (adapter.isConnected()) await adapter.disconnect(); });

  it('callers (incoming edges) are reachable: query_call_graph direction=callers', async () => {
    const nodes = await bfsGraph(adapter as any, 'S1', 'symAuth', { maxDepth: 1 });
    expect(nodes.map((n) => n.id)).toEqual(['symCaller']);
  });

  it('outgoing edges still work and an edge with NULL target never returns the root', async () => {
    const nodes = await bfsGraph(adapter as any, 'S1', 'symCaller', { maxDepth: 1 });
    expect(nodes.map((n) => n.id)).toEqual(['symAuth']);
    expect((await bfsGraph(adapter as any, 'S1', 'symAuth', { maxDepth: 2 })).map((n) => n.id)).not.toContain('symAuth');
  });

  it('maxDepth = 0 returns no nodes (N2)', async () => {
    expect(await bfsGraph(adapter as any, 'S1', 'symAuth', { maxDepth: 0 })).toEqual([]);
  });

  it('kind filter is bound as parameters, quotes cannot break the query (N1)', async () => {
    const nodes = await bfsGraph(adapter as any, 'S1', 'symAuth', { kinds: ["CALLS' OR '1'='1"] });
    expect(nodes).toEqual([]);
  });
});
