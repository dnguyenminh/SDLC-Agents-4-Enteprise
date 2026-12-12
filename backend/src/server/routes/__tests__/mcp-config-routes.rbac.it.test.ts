/**
 * SA4E-445 RES-03 — RBAC on the MCP server configuration APIs.
 *
 * `requireSa4eSession` proves that the caller holds a live DB session. That is
 * NOT authorization: the seeded group `grp-viewer` has no MCP permission and
 * `grp-dev` only has MCP_ACCESS, yet both could manage MCP server configs —
 * a process-execution primitive.
 *
 * Uses the REAL createConfiguredApp (middleware stack + MCP config routes) and
 * the REAL admin SQLite DB, so the permission guard is exercised end to end.
 */
import { describe, it, expect, beforeAll, beforeEach } from 'vitest';
import type { Hono } from 'hono';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { ModuleRegistry } from '../../../modules/ModuleRegistry.js';
import { silentLogger } from '../../../__tests__/sa4e-testkit.js';
import { createSession, createUser, initAdapters } from '../../../admin/admin-db.js';
import { createConfiguredApp } from '../../HttpRouteRegistrar.js';
import { McpConfigService } from '../../../modules/orchestration/McpConfigService.js';
import type { McpClientManager } from '../../../modules/orchestration/McpClientManager.js';
import type { IModule } from '../../../types/module.js';

function stubClientManager(): McpClientManager {
  return {
    connectServer: async () => {
      throw new Error('stub client manager does not spawn real MCP servers');
    },
    disconnectServer: async () => undefined,
    isServerConnected: () => false,
    getServerToolCount: () => 0,
  } as unknown as McpClientManager;
}

function stubOrchestrationModule(): IModule {
  return {
    name: 'orchestration',
    status: 'ready',
    initialize: async () => undefined,
    shutdown: async () => undefined,
    getToolHandlers: () => new Map(),
    getToolDefinitions: () => [],
    getClientManager: stubClientManager,
  } as unknown as IModule;
}

/** Create a user in the given access group and return a live session token. */
async function sessionFor(groupId: string, label: string): Promise<string> {
  const stamp = `${label}-${Date.now()}-${Math.floor(Math.random() * 100000)}`;
  const user = await createUser(stamp, `${stamp}@test.local`, 'Uat!123456', groupId);
  const session = await createSession(user.userId, 'TestDevice', '127.0.0.1');
  return session.token;
}

describe('SA4E-445 RES-03: /api/mcp-servers authorization', () => {
  let app: Hono;
  let viewerToken: string;
  let devToken: string;
  let opsToken: string;

  beforeAll(async () => {
    await initAdapters();
    viewerToken = await sessionFor('grp-viewer', 'viewer');
    devToken = await sessionFor('grp-dev', 'dev');
    opsToken = await sessionFor('grp-mcp-ops', 'ops');
  });

  beforeEach(() => {
    const workspace = fs.mkdtempSync(path.join(os.tmpdir(), 'sa4e-445-rbac-'));
    const registry = new ModuleRegistry(silentLogger());
    registry.register(stubOrchestrationModule());
    app = createConfiguredApp({
      port: 0,
      host: '127.0.0.1',
      logger: silentLogger(),
      registry,
      version: 'test',
      mcpConfigService: new McpConfigService(workspace, '.code-intel'),
    });
  });

  const headers = (token: string): Record<string, string> => ({
    Authorization: `Bearer ${token}`,
    'Content-Type': 'application/json',
  });

  const post = (token: string, body: unknown) =>
    app.request('/api/mcp-servers', {
      method: 'POST',
      headers: headers(token),
      body: JSON.stringify(body),
    });

  const del = (token: string, name: string) =>
    app.request(`/api/mcp-servers/${name}`, { method: 'DELETE', headers: headers(token) });

  it('rejects a session whose group has NO MCP permission with 403', async () => {
    const res = await post(viewerToken, { name: 'viewer-server', command: 'npx' });
    expect(res.status).toBe(403);
    const body = (await res.json()) as { error: { code: string; message: string } };
    expect(body.error.message).toContain('MCP_MANAGE');
  });

  it('rejects a viewer DELETE with 403', async () => {
    const res = await del(viewerToken, 'anything');
    expect(res.status).toBe(403);
  });

  it('rejects a viewer GET with 403 (no MCP_ACCESS either)', async () => {
    const res = await app.request('/api/mcp-servers', { headers: headers(viewerToken) });
    expect(res.status).toBe(403);
  });

  it('allows GET for MCP_ACCESS but rejects POST for the same session', async () => {
    const get = await app.request('/api/mcp-servers', { headers: headers(devToken) });
    expect(get.status).toBe(200);
    const postRes = await post(devToken, { name: 'dev-server', command: 'npx' });
    expect(postRes.status).toBe(403);
  });

  it('allows a MCP_MANAGE session to create and delete a config', async () => {
    const created = await post(opsToken, { name: 'ops-server', command: 'npx', args: ['-y', 'server-filesystem'] });
    expect(created.status).toBe(201);
    const res = await del(opsToken, 'ops-server');
    expect(res.status).toBe(200);
  });

  it('keeps rejecting an unauthenticated request with 401', async () => {
    const res = await app.request('/api/mcp-servers');
    expect(res.status).toBe(401);
  });
});
