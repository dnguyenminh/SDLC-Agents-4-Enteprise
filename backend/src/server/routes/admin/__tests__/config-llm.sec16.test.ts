/**
 * SEC-16 regression — GET /api/admin/llm/models must validate user-supplied ?baseUrl=
 * (SSRF) and must not follow redirects on user-supplied URLs.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { Hono } from 'hono';

const llmConfig = { baseUrl: 'http://localhost:11434', provider: 'openai', model: 'm' };
vi.mock('../config-effective.js', () => ({
  getEffectiveConfig: async () => ({ llm: { ...llmConfig } }),
}));

import { registerConfigLlmRoutes } from '../config-llm.js';

const ctx = {
  requireAuth: async () => ({ userId: 'u1' }),
  requirePermission: async () => ({ roleData: {} }),
  logger: { debug: () => {}, warn: () => {}, error: () => {}, info: () => {} },
} as never;

function app(): Hono {
  const a = new Hono();
  registerConfigLlmRoutes(a, ctx);
  return a;
}

describe('SEC-16: GET /api/admin/llm/models', () => {
  let fetchMock: ReturnType<typeof vi.fn>;
  beforeEach(() => {
    fetchMock = vi.fn(async () => new Response(JSON.stringify({ data: [{ id: 'x' }] }), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
  });

  it.each([
    'http://169.254.169.254/latest/meta-data',
    'http://10.0.0.5',
    'http://localhost.evil.com',
  ])('blocks internal/lookalike baseUrl %s without fetching', async (u) => {
    const res = await app().request('/api/admin/llm/models?baseUrl=' + encodeURIComponent(u));
    const body: any = await res.json();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(res.status).toBe(400);
    expect(body.models).toEqual([]);
  });

  it('does not leak raw error message', async () => {
    fetchMock.mockRejectedValueOnce(new Error('connect ECONNREFUSED 10.1.2.3:80 secret'));
    const res = await app().request('/api/admin/llm/models?baseUrl=' + encodeURIComponent('http://127.0.0.1:1234'));
    const body: any = await res.json();
    expect(JSON.stringify(body)).not.toContain('10.1.2.3');
  });

  it('allows loopback and uses redirect:manual', async () => {
    const res = await app().request('/api/admin/llm/models?baseUrl=' + encodeURIComponent('http://127.0.0.1:1234'));
    expect(res.status).toBe(200);
    expect(fetchMock.mock.calls[0][1].redirect).toBe('manual');
  });
});

describe('SEC-16: POST /api/admin/llm/test redirect handling', () => {
  it('uses redirect:manual on every outbound fetch', async () => {
    llmConfig.baseUrl = 'http://127.0.0.1:1234';
    const fetchMock = vi.fn(async () => new Response('{}', { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    await app().request('/api/admin/llm/test', { method: 'POST' });
    expect(fetchMock).toHaveBeenCalled();
    for (const call of fetchMock.mock.calls) expect((call[1] as RequestInit).redirect).toBe('manual');
  });
});
