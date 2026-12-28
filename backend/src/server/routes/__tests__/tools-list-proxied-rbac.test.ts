/**
 * Verifies GET /mcp/tools/list merges backend + proxied custom MCP tools,
 * prevents shadowing by backend tools, and enforces per-user RBAC toolAccess.
 */
import { describe, expect, it, vi } from 'vitest';
import { Hono } from 'hono';
import pino from 'pino';
import { createToolsRoute } from '../tools.js';
import type { ToolRouter } from '../../../tool-router/ToolRouter.js';
import type { ToolPolicyStore } from '../../tool-policy/ToolPolicyStore.js';

vi.mock('../../middleware/api-key-auth.js', () => ({
  isApiKeyAuthEnabled: () => false,
  safeCompare: () => false,
}));

vi.mock('../../../admin/db/sessions.js', () => ({
  validateSession: async (tok: string) => {
    if (tok === 'tok-admin') return { userId: 'u-admin' };
    if (tok === 'tok-limited') return { userId: 'u-limited' };
    return null;
  },
}));

vi.mock('../../middleware/jwt-auth.js', () => ({
  verifyJwtToken: async () => ({ valid: false, payload: null }),
}));

function makeApp() {
  const router = {
    listTools: () => [
      { name: 'code_search', description: 'backend search', category: 'code-intel', inputSchema: { type: 'object' } },
      { name: 'shared_tool', description: 'backend wins', category: 'code-intel', inputSchema: { type: 'object' } },
    ],
  } as unknown as ToolRouter;

  const proxiedTools = [
    { name: 'custom_crm_query', description: 'custom mcp', category: 'custom-crm', inputSchema: { type: 'object' } },
    { name: 'shared_tool', description: 'must not shadow backend', category: 'custom-crm', inputSchema: { type: 'object' } },
  ];

  const policyStore = {
    getEffectivePolicy: async () => ({ visibility: 'visible', outputMasking: 'none', requireApproval: false }),
  } as unknown as ToolPolicyStore;

  const getPermissions = async (uid: string) => {
    if (uid === 'u-admin') {
      return [{
        permissionId: 'MCP_ACCESS',
        roleData: { toolAccess: { 'code-intel': { enabled: true }, 'custom-crm': { enabled: true } } },
      }];
    }
    return [{
      permissionId: 'MCP_ACCESS',
      roleData: { toolAccess: { 'code-intel': { enabled: true, tools: { code_search: true, shared_tool: false } } } },
    }];
  };

  const app = new Hono();
  app.route('/', createToolsRoute(router, pino({ level: 'silent' }), {
    policyStore,
    getProxiedTools: () => proxiedTools,
    getOwningServer: (name) => (name === 'custom_crm_query' ? 'custom-crm' : undefined),
    getPermissions,
  }));
  return app;
}

describe('GET /mcp/tools/list — backend + custom MCP tools + RBAC', () => {
  it('returns 401 when unauthenticated', async () => {
    const res = await makeApp().request('/mcp/tools/list');
    expect(res.status).toBe(401);
  });

  it('returns backend + proxied custom MCP tools for full-access user without shadowing', async () => {
    const res = await makeApp().request('/mcp/tools/list', {
      headers: { Authorization: 'Bearer tok-admin' },
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { tools: Array<{ name: string; source: string; description: string }> };
    const names = body.tools.map((t) => t.name);
    expect(names).toEqual(['code_search', 'shared_tool', 'custom_crm_query']);
    expect(body.tools.find((t) => t.name === 'shared_tool')?.description).toBe('backend wins');
    expect(body.tools.find((t) => t.name === 'shared_tool')?.source).toBe('backend');
    expect(body.tools.find((t) => t.name === 'custom_crm_query')?.source).toBe('mcp-proxied');
  });

  it('hides unauthorized backend and custom MCP tools for limited user', async () => {
    const res = await makeApp().request('/mcp/tools/list', {
      headers: { Authorization: 'Bearer tok-limited' },
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { tools: Array<{ name: string }> };
    expect(body.tools.map((t) => t.name)).toEqual(['code_search']);
  });
});
