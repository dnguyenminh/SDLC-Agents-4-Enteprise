/**
 * SA4E-459 Wave B1 — every SA4E-469/470/471 setting is in the backend admin config screen:
 * visible with meta, PATCHable (hot; rerankerModelId requires a restart), zod-validated (type + bounds),
 * read by the features through getKbRag (no restart), plus the read-only kbRagStatus rows.
 */
import { describe, it, expect, beforeAll, beforeEach, afterAll } from 'vitest';
import { Hono } from 'hono';
import { setupAdmin } from './admin.helpers.js';
import { getKbRag, setKbRagForTest } from '../../../config/kb-rag/kb-rag-store.js';
let app: Hono;
let headers: () => Record<string, string>;
/** B1 keys with a valid new value and an invalid one. */
const B1: Array<[string, unknown, unknown]> = [
  ['rerankerEnabled', true, 'maybe'], ['rerankerModelId', 'Xenova/bge-reranker-base', ''],
  ['rerankerTopIn', 40, 0], ['rerankerTopOut', 8, 1.5], ['rerankerTimeoutMs', 2000, 10], ['rerankerCacheTtlSec', 60, -1],
  ['cragEnabled', true, 'x'], ['cragThreshold', 0.5, 1.5], ['cragMaxRounds', 3, 9], ['cragTokenBudget', 900, 50],
  ['docGraphEnabled', true, 2], ['docGraphMaxDepth', 3, 4], ['docGraphNodeCap', 100, 0],
];
const patch = (key: string, value: unknown) => app.request(`/api/admin/config/kbRag/${key}`, {
  method: 'PATCH', headers: headers(), body: JSON.stringify({ value }),
});
const getConfig = async () => (await (await app.request('/api/admin/config', { headers: headers() })).json()) as any;
beforeAll(async () => { const ctx = await setupAdmin(); app = ctx.app; headers = ctx.authHeaders; });
beforeEach(() => setKbRagForTest({}));
afterAll(() => setKbRagForTest(null));
describe('Admin config — kbRag B1 settings (469/470/471)', () => {
  it('GET lists every B1 key with its env var and restart flag', async () => {
    const body = await getConfig();
    for (const [key] of B1) {
      expect(body.config.kbRag).toHaveProperty(key);
      expect(body.config.kbRagMeta[key]).toMatchObject({ source: 'default', locked: false, requiresRestart: key === 'rerankerModelId' });
      expect(body.config.kbRagMeta[key].envVar).toMatch(/^KB_/);
    }
    expect(body.config.kbRag).toMatchObject({ rerankerEnabled: false, cragEnabled: false, docGraphEnabled: false, rerankerTopIn: 50, rerankerTopOut: 10, docGraphMaxDepth: 2 });
  });
  it.each(B1)('PATCH %s = %j applies without restart (except the model id); invalid %j is 400', async (key, good, bad) => {
    const ok = await patch(key, good);
    expect(ok.status).toBe(200);
    expect((await ok.json()).requiresRestart).toBe(key === 'rerankerModelId');
    expect((getKbRag() as unknown as Record<string, unknown>)[key]).toEqual(good);
    expect((await patch(key, bad)).status).toBe(400);
  });
  it('read-only status rows: model presence + doc-graph edge count, not editable', async () => {
    const body = await getConfig();
    expect(typeof body.config.kbRagStatus.rerankerModelPresent).toBe('boolean');
    expect(typeof body.config.kbRagStatus.docGraphEdgeCount).toBe('number');
    expect((await app.request('/api/admin/config/kbRagStatus/docGraphEdgeCount', { method: 'PATCH', headers: headers(), body: JSON.stringify({ value: 5 }) })).status).toBe(400);
  });
  it('the served admin SPA renders number/text kbRag inputs', async () => {
    const html = await (await app.request('/admin', { headers: headers() })).text();
    expect(html).toContain("section==='kbRag'?(<span data-testid={'kbrag-'+k}");
    expect(html).toContain("typeof v==='number'?Number(e.target.value)");
  });
});
