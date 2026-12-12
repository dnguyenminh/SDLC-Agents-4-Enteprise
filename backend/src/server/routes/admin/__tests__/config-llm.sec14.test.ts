/**
 * SEC-14 regression — LLM test endpoint must match loopback hosts EXACTLY
 * (URL.hostname), not via an unanchored regex that `localhost.evil.com` bypasses.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { Hono } from 'hono';

const llmConfig = { baseUrl: '', provider: 'openai', model: 'm' };
vi.mock('../config-effective.js', () => ({
  getEffectiveConfig: async () => ({ llm: { ...llmConfig } }),
}));

import { registerConfigLlmRoutes } from '../config-llm.js';

const ctx = {
  requireAuth: async () => ({ userId: 'u1' }),
  requirePermission: async () => ({ roleData: {} }),
  logger: { debug: () => {}, warn: () => {}, error: () => {}, info: () => {} },
} as never;

async function callTest(baseUrl: string): Promise<{ status: number; body: any }> {
  llmConfig.baseUrl = baseUrl;
  const app = new Hono();
  registerConfigLlmRoutes(app, ctx);
  const res = await app.request('/api/admin/llm/test', { method: 'POST' });
  return { status: res.status, body: await res.json() };
}

describe('SEC-14: /api/admin/llm/test SSRF host matching', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('fetch failed'); }));
  });

  it.each(['http://localhost.evil.com:80', 'http://127.0.0.1.evil.com'])('blocks lookalike host %s', async (url) => {
    const { status, body } = await callTest(url);
    expect(status).toBe(400);
    expect(body.message).toContain('SSRF blocked');
  });

  it.each(['http://localhost:8080', 'http://127.0.0.1:1234', 'http://[::1]:9000'])('still allows exact loopback %s', async (url) => {
    const { body } = await callTest(url);
    expect(body.message ?? '').not.toContain('SSRF blocked');
  });
});
