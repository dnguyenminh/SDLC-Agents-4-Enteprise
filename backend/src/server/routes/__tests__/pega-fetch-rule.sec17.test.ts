/**
 * SEC-17 regression — POST /pega/fetch-rule must not send credentials to a host
 * that is not the admin-configured PEGA_ENDPOINT, and must never follow redirects.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { Hono } from 'hono';
import { registerPegaToolRoutes } from '../pega-routes-tools.js';

const ctx = {
  logger: { debug: () => {}, warn: () => {}, error: () => {}, info: () => {} },
  getPegaService: () => null,
  getChecksumStore: () => null,
} as never;

function post(body: unknown): Promise<Response> {
  const app = new Hono();
  registerPegaToolRoutes(app as never, ctx);
  return app.request('/pega/fetch-rule', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}
const rule = { pxObjClass: 'Rule-Obj-Activity', pyRuleName: 'X', insKey: 'K', authHeader: 'Basic c2VjcmV0' };

describe('SEC-17: /pega/fetch-rule SSRF + credential exfiltration', () => {
  let fetchMock: ReturnType<typeof vi.fn>;
  beforeEach(() => {
    fetchMock = vi.fn(async () => new Response('{}', { status: 404 }));
    vi.stubGlobal('fetch', fetchMock);
    vi.stubEnv('PEGA_ENDPOINT', 'https://pega.example.com/prweb');
  });
  afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

  it.each(['http://169.254.169.254/latest', 'http://127.0.0.1:8080', 'https://evil.example.org'])(
    'rejects non-allowlisted endpoint %s without any outbound request', async (pegaEndpoint) => {
      const res = await post({ ...rule, pegaEndpoint });
      expect(res.status).toBe(403);
      expect(fetchMock).not.toHaveBeenCalled();
      expect(JSON.stringify(await res.json())).not.toContain('c2VjcmV0');
    });

  it('rejects any endpoint when PEGA_ENDPOINT is not configured (default deny)', async () => {
    vi.stubEnv('PEGA_ENDPOINT', '');
    const res = await post({ ...rule, pegaEndpoint: 'https://pega.example.com/prweb' });
    expect(res.status).toBe(403);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('allows the configured origin and never follows redirects', async () => {
    const res = await post({ ...rule, pegaEndpoint: 'https://pega.example.com/prweb' });
    expect(res.status).toBe(200);
    expect(fetchMock).toHaveBeenCalled();
    for (const [, init] of fetchMock.mock.calls) expect(init?.redirect).toBe('manual');
  });

  it('does not leak internal error text on failure', async () => {
    const res = await post({ ...rule, pxObjClass: undefined, pegaEndpoint: 'not a url' });
    expect(JSON.stringify(await res.json())).not.toMatch(/ECONN|ENOTFOUND|at \w+ \(/);
  });
});
