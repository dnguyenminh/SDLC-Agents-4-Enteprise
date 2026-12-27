/**
 * SA4E-459 Wave A — admin config screen API for kbRag.hybridSearchEnabled:
 * visible with source/locked/restart metadata, editable (hot, no restart), history,
 * zod validation, env lock (409), reset, auth, and hot effect on mem_search routing.
 */
import { describe, it, expect, beforeAll, beforeEach, afterAll } from 'vitest';
import { Hono } from 'hono';
import { setupAdmin } from './admin.helpers.js';
import { isHybridSearchEnabled } from '../../../modules/memory/engine/hybrid/hybrid-config.js';
import { setKbRagForTest } from '../../../config/kb-rag/kb-rag-store.js';
import { HYBRID_SEARCH_DEFAULT } from '../../../config/kb-rag/kb-rag-schema.js';

let app: Hono;
let headers: () => Record<string, string>;
const saved = process.env.KB_HYBRID_SEARCH_ENABLED;

const patch = (value: unknown) => app.request('/api/admin/config/kbRag/hybridSearchEnabled', {
  method: 'PATCH', headers: headers(), body: JSON.stringify({ value }),
});
const getConfig = async () => (await (await app.request('/api/admin/config', { headers: headers() })).json()) as any;

beforeAll(async () => { const ctx = await setupAdmin(); app = ctx.app; headers = ctx.authHeaders; });
beforeEach(() => { delete process.env.KB_HYBRID_SEARCH_ENABLED; setKbRagForTest({}); });
afterAll(() => {
  if (saved === undefined) delete process.env.KB_HYBRID_SEARCH_ENABLED; else process.env.KB_HYBRID_SEARCH_ENABLED = saved;
  setKbRagForTest(null);
});

describe('Admin config — kbRag.hybridSearchEnabled', () => {
  it('GET shows the setting with source, locked and requiresRestart=false (shipped default)', async () => {
    const body = await getConfig();
    expect(body.config.kbRag.hybridSearchEnabled).toBe(HYBRID_SEARCH_DEFAULT);
    expect(body.config.kbRagMeta.hybridSearchEnabled).toMatchObject({ source: 'default', locked: false, requiresRestart: false, envVar: 'KB_HYBRID_SEARCH_ENABLED' });
  });

  it('PATCH true->false->true is hot (no restart), reaches mem_search routing and is listed in history', async () => {
    const off = await patch(false);
    expect(off.status).toBe(200);
    expect(await off.json()).toMatchObject({ success: true, requiresRestart: false, value: false });
    expect(isHybridSearchEnabled()).toBe(false);
    expect((await patch(true)).status).toBe(200);
    expect(isHybridSearchEnabled()).toBe(true);
    const hist = (await (await app.request('/api/admin/config/history', { headers: headers() })).json()) as any;
    const rows = hist.history.filter((h: any) => h.section === 'kbRag' && h.key === 'hybridSearchEnabled');
    expect(rows.length).toBeGreaterThanOrEqual(2);
    expect(rows[0]).toMatchObject({ newValue: 'true', changedBy: 'admin', requiresRestart: false });
    expect(rows[1].newValue).toBe('false');
  });

  it('accepts the strings "0"/"1" and rejects invalid values with 400', async () => {
    expect((await patch('0')).status).toBe(200);
    expect(isHybridSearchEnabled()).toBe(false);
    const bad = await patch('maybe');
    expect(bad.status).toBe(400);
    expect(((await bad.json()) as any).error).toContain('hybridSearchEnabled');
    expect(isHybridSearchEnabled()).toBe(false);
  });

  it('an unknown kbRag key is 404', async () => {
    const res = await app.request('/api/admin/config/kbRag/nope', { method: 'PATCH', headers: headers(), body: JSON.stringify({ value: true }) });
    expect(res.status).toBe(404);
  });

  it('env KB_HYBRID_SEARCH_ENABLED wins, locks the key and PATCH answers 409 LOCKED_BY_ENV', async () => {
    process.env.KB_HYBRID_SEARCH_ENABLED = '0';
    const body = await getConfig();
    expect(body.config.kbRag.hybridSearchEnabled).toBe(false);
    expect(body.config.kbRagMeta.hybridSearchEnabled).toMatchObject({ source: 'env', locked: true });
    const res = await patch(true);
    expect(res.status).toBe(409);
    expect(((await res.json()) as any).error).toBe('LOCKED_BY_ENV');
  });

  it('reset clears the admin override back to the default', async () => {
    await patch(false);
    const res = await app.request('/api/admin/config/kbRag/reset', { method: 'POST', headers: headers() });
    expect(res.status).toBe(200);
    const body = await getConfig();
    expect(body.config.kbRagMeta.hybridSearchEnabled.source).toBe('default');
    expect(body.config.kbRag.hybridSearchEnabled).toBe(HYBRID_SEARCH_DEFAULT);
  });

  it('requires authentication (401 without a token)', async () => {
    const res = await app.request('/api/admin/config/kbRag/hybridSearchEnabled', {
      method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ value: false }),
    });
    expect(res.status).toBe(401);
  });

  it('the served admin SPA renders the kbRag toggle (marker saveKbRag / kbrag-)', async () => {
    const res = await app.request('/admin');
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain('saveKbRag');
    expect(html).toContain("'kbrag-'+k");
    expect(html).toContain("s!=='kbRagMeta'");
  });
});