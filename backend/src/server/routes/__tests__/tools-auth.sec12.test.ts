/**
 * SEC-12 regression — POST /mcp/tools/call must require an authenticated principal.
 * (tests/vitest.setup.ts sets CODE_INTEL_API_KEY=test-api-key-01, so API-key mode is active.)
 * Unauthenticated X-User-Id / X-Project-Id / X-Workspace-Root headers must never be trusted.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { Hono } from 'hono';
import { createToolsRoute } from '../tools.js';


let routed: Record<string, unknown> | undefined;
const router = {
  listTools: () => [{ name: 'echo', description: '', inputSchema: {} }],
  route: async (req: { arguments: Record<string, unknown> }) => { routed = req.arguments; return { ok: true }; },
} as never;
const logger = { warn: () => {}, error: () => {}, info: () => {}, debug: () => {} } as never;

function call(headers: Record<string, string>): Promise<Response> {
  const app = new Hono();
  app.route('/', createToolsRoute(router, logger));
  return app.request('/mcp/tools/call', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify({ tool_name: 'echo', arguments: {} }),
  });
}

describe('SEC-12: /mcp/tools/call authentication', () => {
  beforeEach(() => { routed = undefined; delete process.env.CODE_INTEL_ALLOW_UNAUTHENTICATED_TOOLS; delete process.env.MCP_WORKSPACE_ROOTS; });
  afterEach(() => { delete process.env.CODE_INTEL_ALLOW_UNAUTHENTICATED_TOOLS; delete process.env.MCP_WORKSPACE_ROOTS; });

  it('401 without Authorization even when X-User-Id: admin is supplied', async () => {
    const res = await call({ 'X-User-Id': 'admin', 'X-Project-Id': 'other' });
    expect(res.status).toBe(401);
    expect(routed).toBeUndefined();
  });

  it('authenticated API-key caller: identity comes from the principal, not X-User-Id', async () => {
    const res = await call({ Authorization: 'Bearer test-api-key-01', 'X-User-Id': 'admin' });
    expect(res.status).toBe(200);
    expect(routed!.__userId).toBe('api-key-user');
  });

  it('explicit dev flag keeps unauthenticated access working', async () => {
    process.env.CODE_INTEL_ALLOW_UNAUTHENTICATED_TOOLS = 'true';
    const res = await call({ 'X-Project-Id': 'p1' });
    expect(res.status).toBe(200);
    expect(routed!.__projectId).toBe('p1');
  });

  it('403 when X-Workspace-Root is outside the configured allowlist', async () => {
    process.env.MCP_WORKSPACE_ROOTS = process.cwd();
    const res = await call({ Authorization: 'Bearer test-api-key-01', 'X-Workspace-Root': 'C:\\somewhere\\else' });
    expect(res.status).toBe(403);
    expect(routed).toBeUndefined();
  });

  it('accepts X-Workspace-Root inside the allowlist', async () => {
    process.env.MCP_WORKSPACE_ROOTS = process.cwd();
    const res = await call({ Authorization: 'Bearer test-api-key-01', 'X-Workspace-Root': process.cwd() });
    expect(res.status).toBe(200);
    expect(routed!.__workspaceRoot).toBe(process.cwd());
  });
});
