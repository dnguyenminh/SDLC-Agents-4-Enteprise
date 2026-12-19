/**
 * SA4E-461 FIX-461-02 (SEC-461-08) — TS-5: the REST edge (POST /mcp/tools/call,
 * tools.ts) must strip a forged top-level/nested _projectContext and stamp the
 * trusted project from X-Project-Id (strip BEFORE stamp). Complements the
 * MCP-transport coverage in mcpServer.scope-strip.it.test.ts — this exercises
 * the tools.ts REST route wiring + the strip-then-stamp order end-to-end.
 * The full "0 hits B via withScopeContext (mem_search/mem_get/mem_crud)" leg is
 * the QA E2E vector; here we assert the edge contract (scope keys never survive).
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { Hono } from 'hono';
import { createToolsRoute } from '../tools.js';

let routed: Record<string, unknown> | undefined;
const warn = vi.fn();
const router = {
  listTools: () => [{ name: 'mem_search', description: '', inputSchema: {} }],
  route: async (req: { arguments: Record<string, unknown> }) => { routed = req.arguments; return { ok: true }; },
} as never;
const logger = { warn, error: () => {}, info: () => {}, debug: () => {} } as never;

function call(headers: Record<string, string>, args: Record<string, unknown>): Promise<Response> {
  const app = new Hono();
  app.route('/', createToolsRoute(router, logger));
  return app.request('/mcp/tools/call', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify({ tool_name: 'mem_search', arguments: args }),
  });
}

const origEnv = process.env.NODE_ENV;

describe('TS-5: REST /mcp/tools/call scope-forgery strip', () => {
  beforeEach(() => {
    routed = undefined;
    warn.mockClear();
    process.env.NODE_ENV = 'development';
    process.env.CODE_INTEL_ALLOW_UNAUTHENTICATED_TOOLS = 'true';
  });
  afterEach(() => {
    process.env.NODE_ENV = origEnv;
    delete process.env.CODE_INTEL_ALLOW_UNAUTHENTICATED_TOOLS;
  });

  it('strips a forged top-level _projectContext and stamps the trusted project', async () => {
    const res = await call({ 'X-Project-Id': 'projA' }, {
      query: 'q', _projectContext: { projectId: 'projB' }, __projectId: 'projB',
    });
    expect(res.status).toBe(200);
    expect(routed!._projectContext).toBeUndefined(); // forged carrier stripped at edge
    expect(routed!.__projectId).toBe('projA');        // trusted stamp from header wins
    expect(routed!.query).toBe('q');
  });

  it('strips a forged _projectContext nested in arguments (deep strip via REST)', async () => {
    const res = await call({ 'X-Project-Id': 'projA' }, {
      query: 'q', nested: { _projectContext: { projectId: 'projB' }, __projectId: 'projB' },
    });
    expect(res.status).toBe(200);
    expect(routed!.nested._projectContext).toBeUndefined();
    expect(routed!.nested.__projectId).toBeUndefined();
  });

  it('logs SCOPE_INJECTION_STRIPPED but NEVER the forged value (B-16)', async () => {
    const res = await call({ 'X-Project-Id': 'projA' }, {
      query: 'q', _projectContext: { projectId: 'secret-projB' },
    });
    expect(res.status).toBe(200);
    const stripped = warn.mock.calls.filter(c => c[1] === 'SCOPE_INJECTION_STRIPPED');
    expect(stripped.length).toBeGreaterThan(0);
    expect(JSON.stringify(warn.mock.calls)).not.toContain('secret-projB');
  });
});
