/**
 * SA4E-459 Wave B3 — every SA4E-473/478 setting is in the backend admin config screen: visible with env var + meta,
 * PATCHable (hot, no restart), zod-validated, read by the features through getKbRag; the read-only OCR/VLM provider
 * status row is exposed; POST /api/admin/kb/web-ingest is permission-gated and maps outcomes to HTTP status.
 */
import { describe, it, expect, beforeAll, beforeEach, afterAll } from 'vitest';
import { Hono } from 'hono';
import pino from 'pino';
import { setupAdmin, TEST_ADMIN_USERNAME, TEST_ADMIN_PASSWORD } from './admin.helpers.js';
import { createAdminRoute } from '../admin.js';
import { getKbRag, setKbRagForTest } from '../../../config/kb-rag/kb-rag-store.js';

let app: Hono;
let headers: () => Record<string, string>;
/** B3 keys: [key, valid value, invalid value, default, env prefix]. */
const B3: Array<[string, unknown, unknown, unknown]> = [
  ['multimodalMaxBytes', 5000000, 10, 20000000], ['multimodalConvertTimeoutMs', 5000, 5, 30000],
  ['multimodalOcrMinChars', 50, 0, 20], ['multimodalVlmEnabled', false, 'maybe', true],
  ['webIngestEnabled', true, 3, false], ['webIngestAllowlist', 'docs.example.com,*.corp.example.org', '', ''],
  ['webIngestMaxBytes', 500000, 5, 2000000], ['webIngestTimeoutMs', 5000, 1, 10000],
  ['webIngestMaxRedirects', 5, 99, 3], ['webIngestRetries', 4, 9, 2], ['webIngestMassInsertMax', 50, 0, 20],
];
const patch = (a: Hono, h: Record<string, string>, key: string, value: unknown) =>
  a.request(`/api/admin/config/kbRag/${key}`, { method: 'PATCH', headers: h, body: JSON.stringify({ value }) });
const getConfig = async () => (await (await app.request('/api/admin/config', { headers: headers() })).json()) as any;
beforeAll(async () => { const ctx = await setupAdmin(); app = ctx.app; headers = ctx.authHeaders; });
beforeEach(() => setKbRagForTest({}));
afterAll(() => setKbRagForTest(null));

describe('Admin config — kbRag B3 settings (473/478)', () => {
  it('GET lists every B3 key with default, env var and no restart flag', async () => {
    const body = await getConfig();
    for (const [key, , , def] of B3) {
      expect(body.config.kbRag[key]).toEqual(def);
      expect(body.config.kbRagMeta[key]).toMatchObject({ source: 'default', locked: false, requiresRestart: false });
      expect(body.config.kbRagMeta[key].envVar).toMatch(/^KB_(MULTIMODAL|WEB_INGEST)_/);
    }
  });

  it.each(B3)('PATCH %s = %j applies without restart; invalid %j is 400', async (key, good, bad) => {
    const ok = await patch(app, headers(), key, good);
    expect(ok.status).toBe(200);
    expect((await ok.json()).requiresRestart).toBe(false);
    expect((getKbRag() as unknown as Record<string, unknown>)[key]).toEqual(good);
    expect((await patch(app, headers(), key, bad)).status).toBe(400);
  });

  it('exposes the read-only ocrProviderStatus row (never faked): not configured without OCR tool / LLM', async () => {
    const body = await getConfig();
    expect(body.config.kbRagStatus.ocrProviderStatus).toBe('OCR_VLM_NOT_CONFIGURED');
  });

  it('the admin SPA renders kbRag keys through the generic renderer', async () => {
    const html = await (await app.request('/admin', { headers: headers() })).text();
    expect(html).toContain("section==='kbRag'");
  });
});

describe('POST /api/admin/kb/web-ingest', () => {
  const seen: Array<Record<string, unknown>> = [];
  let result = { status: 'INGESTED', url: 'https://docs.example.com/a', entries: 1 } as Record<string, unknown>;
  let route: Hono;
  let h: Record<string, string>;
  beforeAll(async () => {
    const registry = { getToolHandlers: () => new Map([['mem_ingest_url', async (args: Record<string, unknown>) => { seen.push(args); return { content: [{ type: 'text', text: JSON.stringify(result) }] }; }]]) };
    route = new Hono();
    route.route('/', createAdminRoute(pino({ level: 'silent' }), registry));
    const login = await route.request('/api/admin/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: TEST_ADMIN_USERNAME, password: TEST_ADMIN_PASSWORD }) });
    const token = ((await login.json()) as { token: string }).token;
    h = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };
  });
  const post = (headersIn: Record<string, string>, body: unknown) => route.request('/api/admin/kb/web-ingest', { method: 'POST', headers: headersIn, body: JSON.stringify(body) });

  it('rejects an unauthenticated call (401) and an invalid body (400)', async () => {
    expect((await post({ 'Content-Type': 'application/json' }, { url: 'https://docs.example.com/a' })).status).toBe(401);
    expect((await post(h, {})).status).toBe(400);
  });

  it('runs the tool with the session actor + tenant scope and returns 200 for INGESTED', async () => {
    const res = await post(h, { url: 'https://docs.example.com/a' });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ status: 'INGESTED' });
    expect(seen.at(-1)).toMatchObject({ url: 'https://docs.example.com/a', actor: TEST_ADMIN_USERNAME });
    expect(seen.at(-1)!.__projectId).toBeDefined();
  });

  it.each([['DOMAIN_NOT_ALLOWED', 403], ['SSRF_BLOCKED', 403], ['DISABLED', 403], ['TOO_LARGE', 413], ['MASS_INSERT_DETECTED', 429], ['TIMEOUT', 504], ['UNCHANGED', 200]])(
    'maps %s to HTTP %i', async (status, http) => {
      result = { status, url: 'x', entries: 0 };
      expect((await post(h, { url: 'https://docs.example.com/a' })).status).toBe(http);
    });
});
