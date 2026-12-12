/**
 * SEC-12 residual — (a) CODE_INTEL_ALLOW_UNAUTHENTICATED_TOOLS is ignored in production,
 * (b) API key comparison in resolveCallerIdentity uses crypto.timingSafeEqual.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { Hono } from 'hono';

const tse = vi.hoisted(() => ({ calls: 0 }));
vi.mock('crypto', async (orig) => {
  const actual = await orig<typeof import('crypto')>();
  const timingSafeEqual = (a: NodeJS.ArrayBufferView, b: NodeJS.ArrayBufferView) => { tse.calls++; return actual.timingSafeEqual(a, b); };
  return { ...actual, default: { ...actual, timingSafeEqual }, timingSafeEqual };
});

import { createToolsRoute } from '../tools.js';

let routed: Record<string, unknown> | undefined;
const warn = vi.fn();
const router = {
  listTools: () => [{ name: 'echo', description: '', inputSchema: {} }],
  route: async (req: { arguments: Record<string, unknown> }) => { routed = req.arguments; return { ok: true }; },
} as never;
const logger = { warn, error: () => {}, info: () => {}, debug: () => {} } as never;
function call(headers: Record<string, string>): Promise<Response> {
  const app = new Hono();
  app.route('/', createToolsRoute(router, logger));
  return app.request('/mcp/tools/call', { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify({ tool_name: 'echo', arguments: {} }) });
}
const origEnv = process.env.NODE_ENV;

describe('SEC-12 residual', () => {
  beforeEach(() => { routed = undefined; tse.calls = 0; warn.mockClear(); process.env.CODE_INTEL_ALLOW_UNAUTHENTICATED_TOOLS = 'true'; });
  afterEach(() => { process.env.NODE_ENV = origEnv; delete process.env.CODE_INTEL_ALLOW_UNAUTHENTICATED_TOOLS; });

  it('production: unauthenticated flag is ignored (401) and a warning is logged', async () => {
    process.env.NODE_ENV = 'production';
    const res = await call({ 'X-User-Id': 'admin' });
    expect(res.status).toBe(401);
    expect(routed).toBeUndefined();
    expect(warn).toHaveBeenCalled();
  });

  it('non-production: flag still honoured', async () => {
    process.env.NODE_ENV = 'development';
    const res = await call({});
    expect(res.status).toBe(200);
  });

  it('API key compare goes through timingSafeEqual; wrong same-length key rejected', async () => {
    process.env.NODE_ENV = 'development';
    const ok = await call({ Authorization: 'Bearer test-api-key-01' });
    expect(ok.status).toBe(200);
    expect(tse.calls).toBeGreaterThan(0);
    delete process.env.CODE_INTEL_ALLOW_UNAUTHENTICATED_TOOLS;
    const bad = await call({ Authorization: 'Bearer test-api-key-02' });
    expect(bad.status).toBe(401);
  });
});

