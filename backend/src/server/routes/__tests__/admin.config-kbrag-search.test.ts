/**
 * SA4E-459 Wave A (A4) — toggling kbRag.hybridSearchEnabled through the admin PATCH
 * route switches the mem_search path of a running process (no restart):
 * on => hybrid JSON envelope, off => legacy text output.
 * The embedder is stubbed to fail fast (the hybrid path then degrades to lexical-only).
 */
import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';

vi.mock('../../../engine/parsers/embedding/EmbeddingService.js', () => ({
  EmbeddingService: { getInstance: () => ({
    generateEmbeddingDetailed: async () => { throw new Error('embedder unavailable in test'); },
    getBackendKind: () => 'onnx',
  }) },
}));

import { Hono } from 'hono';
import { setupAdmin } from './admin.helpers.js';
import { setKbRagForTest } from '../../../config/kb-rag/kb-rag-store.js';
import { MemoryEngine } from '../../../modules/memory/engine/index.js';
import { handleSearch } from '../../../modules/memory/dispatchers/search.js';
import { makeHybridDb, seedProject } from '../../../modules/memory/engine/hybrid/__tests__/hybrid-test-fixtures.js';

const PROJECT = 'proj-toggle';
let app: Hono;
let headers: () => Record<string, string>;
let engine: MemoryEngine;
let close: () => Promise<void>;
const saved = process.env.KB_HYBRID_SEARCH_ENABLED;

beforeAll(async () => {
  delete process.env.KB_HYBRID_SEARCH_ENABLED;
  setKbRagForTest({});
  const ctx = await setupAdmin();
  app = ctx.app; headers = ctx.authHeaders;
  const db = await makeHybridDb();
  await seedProject(db, PROJECT, [{ content: 'toggle retrieval notes', summary: 'toggle notes' }]);
  engine = new MemoryEngine(db);
  close = () => db.disconnect();
});
afterAll(async () => {
  if (saved === undefined) delete process.env.KB_HYBRID_SEARCH_ENABLED; else process.env.KB_HYBRID_SEARCH_ENABLED = saved;
  setKbRagForTest(null);
  await close();
});

const patch = (value: boolean) => app.request('/api/admin/config/kbRag/hybridSearchEnabled', {
  method: 'PATCH', headers: headers(), body: JSON.stringify({ value }),
});
const search = () => handleSearch(engine, { userId: 'tester', projectId: PROJECT }, { query: 'toggle retrieval', limit: 5 });

describe('kbRag.hybridSearchEnabled — hot switch of the mem_search path', () => {
  it('PATCH on => hybrid envelope (degraded lexical-only with the stub embedder)', async () => {
    expect((await patch(true)).status).toBe(200);
    const envelope = JSON.parse(await search());
    expect(envelope.error).toBeNull();
    expect(envelope.data.degraded).toBe(true);
    expect(envelope.data.results.length).toBeGreaterThan(0);
  });

  it('PATCH off => legacy text output, same process, no restart', async () => {
    expect((await patch(false)).status).toBe(200);
    const out = await search();
    expect(out).toContain('Found');
    expect(() => JSON.parse(out)).toThrow();
  });
});
