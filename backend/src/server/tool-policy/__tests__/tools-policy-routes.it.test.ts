/**
 * Integration tests for SA4E-483 tool policy enforcement across:
 * - GET /mcp/tools/list (`_policy` metadata, `?includeHidden=true` MCP_MANAGE gate per SEC-483-04)
 * - POST /mcp/tools/call (403 hidden, default masking, execute_dynamic_tool bypass blocked per SEC-483-01)
 * - find_tools widened filtering (OI-02)
 * - PUT /api/admin/mcp/servers/:id/tools/:toolName/policy + recordAudit (SEC-483-07)
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import pino from 'pino';
import { Hono } from 'hono';
import { ToolPolicyStore } from '../ToolPolicyStore.js';
import { createToolsRoute } from '../../routes/tools.js';
import { searchVisibleTools } from '../../../modules/orchestration/find-tools-filter.js';
import { updateAdminMcpToolPolicyHandler, AUDIT_ACTION_TOOL_POLICY_UPDATE } from '../../routes/admin/mcp-policy-handlers.js';
import type { ToolRouter } from '../../../tool-router/ToolRouter.js';
import type { AdminContext } from '../../routes/admin/context.js';

const FAKE_KEY = 'sk-1234567890abcdefghijklmnop';

const recordAuditMock = vi.hoisted(() => vi.fn(async () => {}));
vi.mock('../../../admin/admin-db.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../admin/admin-db.js')>();
  return { ...actual, recordAudit: recordAuditMock };
});

vi.mock('../../../admin/db/sessions.js', () => ({
  validateSession: vi.fn(async (token: string) => {
    if (token === 'admin-tok') return { userId: 'admin-1', username: 'admin' };
    if (token === 'user-tok') return { userId: 'user-1', username: 'alice' };
    return null;
  }),
}));

vi.mock('../../middleware/api-key-auth.js', () => ({
  isApiKeyAuthEnabled: () => false,
  safeCompare: () => false,
}));

vi.mock('../../middleware/jwt-auth.js', () => ({
  verifyJwtToken: vi.fn(async () => ({ valid: false, payload: null })),
  allowedProjectsFromClaims: () => [],
}));

describe('SA4E-483 tools policy routes (integration)', () => {
  const logger = pino({ level: 'silent' });
  let store: ToolPolicyStore;
  let routeSpy: ReturnType<typeof vi.fn>;
  let app: Hono;

  const permMap: Record<string, Array<{ permissionId: string; roleData?: unknown }>> = {
    'admin-1': [{ permissionId: 'MCP_ACCESS', roleData: {} }, { permissionId: 'MCP_MANAGE', roleData: { allowedServers: ['*'] } }],
    'user-1': [{ permissionId: 'MCP_ACCESS', roleData: {} }],
  };

  beforeEach(() => {
    recordAuditMock.mockClear();
    store = new ToolPolicyStore(null);
    routeSpy = vi.fn(async ({ tool_name }) => ({
      content: [{ type: 'text', text: tool_name === 'mem_search' ? `token=${FAKE_KEY}` : `ok:${tool_name}` }],
      isError: false,
    }));
    const router = {
      listTools: () => [
        { name: 'mem_search', description: 'Search memory', category: 'memory', inputSchema: {} },
        { name: 'secret_tool', description: 'Restricted', category: 'memory', inputSchema: {} },
        { name: 'execute_dynamic_tool', description: 'Dynamic exec', category: 'orchestration', inputSchema: {} },
      ],
      route: routeSpy,
    } as unknown as ToolRouter;

    app = createToolsRoute(router, logger, {
      policyStore: store,
      getPermissions: async (uid) => permMap[uid] ?? [],
    });
  });

  it('gates ?includeHidden=true strictly to MCP_MANAGE callers (SEC-483-04)', async () => {
    await store.upsertPolicy('code-intel', 'secret_tool', { visibility: 'hidden' }, 'admin-1');

    const userRes = await app.request('/mcp/tools/list?includeHidden=true', {
      headers: { Authorization: 'Bearer user-tok' },
    });
    expect(userRes.status).toBe(200);
    const userBody = (await userRes.json()) as { tools: Array<{ name: string; _policy: unknown }> };
    expect(userBody.tools.map((t) => t.name)).not.toContain('secret_tool');
    expect(userBody.tools.find((t) => t.name === 'mem_search')?._policy).toEqual({
      visibility: 'visible', outputMasking: 'pii-secrets', requireApproval: 'default',
    });

    const adminRes = await app.request('/mcp/tools/list?includeHidden=true', {
      headers: { Authorization: 'Bearer admin-tok' },
    });
    expect(adminRes.status).toBe(200);
    const adminBody = (await adminRes.json()) as { tools: Array<{ name: string }> };
    expect(adminBody.tools.map((t) => t.name)).toContain('secret_tool');
  });

  it('blocks direct call and execute_dynamic_tool bypass to hidden tools (SEC-483-01)', async () => {
    await store.upsertPolicy('code-intel', 'secret_tool', { visibility: 'hidden' }, 'admin-1');

    const direct = await app.request('/mcp/tools/call', {
      method: 'POST',
      headers: { Authorization: 'Bearer user-tok', 'Content-Type': 'application/json' },
      body: JSON.stringify({ tool_name: 'secret_tool', arguments: {} }),
    });
    expect(direct.status).toBe(403);
    expect(routeSpy).not.toHaveBeenCalled();

    const dynamic = await app.request('/mcp/tools/call', {
      method: 'POST',
      headers: { Authorization: 'Bearer user-tok', 'Content-Type': 'application/json' },
      body: JSON.stringify({ tool_name: 'execute_dynamic_tool', arguments: { toolName: 'secret_tool', arguments: {} } }),
    });
    expect(dynamic.status).toBe(403);
    expect(routeSpy).not.toHaveBeenCalled();
  });

  it('applies default pii-secrets masking on mem_search responses', async () => {
    const res = await app.request('/mcp/tools/call', {
      method: 'POST',
      headers: { Authorization: 'Bearer user-tok', 'Content-Type': 'application/json' },
      body: JSON.stringify({ tool_name: 'mem_search', arguments: { query: 'test' } }),
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { content: Array<{ text: string }> };
    expect(body.content[0].text).not.toContain(FAKE_KEY);
    expect(body.content[0].text).toContain('[REDACTED]');
  });

  it('filters hidden tools out in find_tools widened search (OI-02)', async () => {
    await store.upsertPolicy('code-intel', 'secret_tool', { visibility: 'hidden' }, 'admin-1');
    const results = await searchVisibleTools({
      searchService: {
        search: async () => [
          { name: 'secret_tool', category: 'memory' },
          { name: 'mem_search', category: 'memory' },
        ],
      } as any,
      query: 'search',
      limit: 1,
      userId: 'user-1',
      policyStore: store,
      getPermissions: async (uid) => permMap[uid] ?? [],
    });
    expect(results).toHaveLength(1);
    expect(results[0].name).toBe('mem_search');
  });

  it('handles PUT .../policy with validation, write-through, and fail-safe recordAudit (SEC-483-07)', async () => {
    const adminApp = new Hono();
    const ctx = {
      logger,
      toolPolicyStore: store,
      toolToggles: {},
      mcpServerLogs: {},
      requireAuth: async () => ({ userId: 'admin-1', username: 'admin' }),
      requirePermission: async () => ({ roleData: { allowedServers: ['*'] } }),
    } as unknown as AdminContext;
    adminApp.put('/api/admin/mcp/servers/:id/tools/:toolName/policy', (c) => updateAdminMcpToolPolicyHandler(ctx, c));

    const res = await adminApp.request('/api/admin/mcp/servers/code-intel/tools/mem_search/policy', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', 'x-forwarded-for': '10.0.0.1' },
      body: JSON.stringify({ visibility: 'hidden', outputMasking: 'strict', requireApproval: 'always' }),
    });
    expect(res.status).toBe(200);
    expect(recordAuditMock).toHaveBeenCalledTimes(1);
    expect(recordAuditMock.mock.calls[0][2]).toBe(AUDIT_ACTION_TOOL_POLICY_UPDATE);
    expect(recordAuditMock.mock.calls[0][6]).toBe('10.0.0.1');

    // Audit failure must NOT roll back committed policy update
    recordAuditMock.mockRejectedValueOnce(new Error('audit DB unavailable'));
    const res2 = await adminApp.request('/api/admin/mcp/servers/code-intel/tools/mem_search/policy', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ visibility: 'visible' }),
    });
    expect(res2.status).toBe(200);
    const effective = await store.getEffectivePolicy('code-intel', 'mem_search');
    expect(effective.visibility).toBe('visible');
  });
});
