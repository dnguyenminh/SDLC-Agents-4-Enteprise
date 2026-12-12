/**
 * SA4E-445 NEW-02(b) — the per-role `allowedServers` scope on the file-based
 * `/api/mcp-servers/*` group.
 *
 * The platform models a per-role server scope in `group_permissions.role_data.
 * allowedServers`. The admin CRUD enforced it, but this group never read it, so
 * a role restricted to a subset of servers could manage EVERY server here.
 *
 * SCOPE KEY of this group: the server NAME (the route is
 * `/api/mcp-servers/:name`) — the admin LIST route filters on the name too.
 *
 * Uses the REAL createConfiguredApp (middleware stack + MCP config routes) and
 * the REAL admin SQLite DB, so the permission guard and the scope enforcement
 * are exercised end to end.
 */
import { describe, it, expect, beforeAll, beforeEach } from 'vitest';
import type { Hono } from 'hono';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { ModuleRegistry } from '../../../modules/ModuleRegistry.js';
import { silentLogger } from '../../../__tests__/sa4e-testkit.js';
import { createGroup, createSession, createUser, initAdapters } from '../../../admin/admin-db.js';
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

/** Create a user in a group that carries the given MCP scope and return a session token. */
async function sessionForScope(roleData: Record<string, unknown>, label: string): Promise<string> {
  const group = await createGroup(`grp-scope-${label}-${Date.now()}`, [
    { permissionId: 'MCP_ACCESS', roleData },
    { permissionId: 'MCP_MANAGE', roleData },
  ]);
  const stamp = `${label}-${Date.now()}-${Math.floor(Math.random() * 100000)}`;
  const user = await createUser(stamp, `${stamp}@test.local`, 'Uat!123456', group.accessGroupId);
  const session = await createSession(user.userId, 'TestDevice', '127.0.0.1');
  return session.token;
}

describe('SA4E-445 NEW-02(b): /api/mcp-servers allowedServers scope', () => {
  let app: Hono;
  let workspace: string;
  let scopedToken: string;
  let wildcardToken: string;
  let unscopedToken: string;

  beforeAll(async () => {
    await initAdapters();
    scopedToken = await sessionForScope({ allowedServers: ['srv-1'] }, 'scoped');
    wildcardToken = await sessionForScope({ allowedServers: ['*'] }, 'wildcard');
    unscopedToken = await sessionForScope({}, 'unscoped');
  });

  beforeEach(() => {
    workspace = fs.mkdtempSync(path.join(os.tmpdir(), 'sa4e-445-scope-'));
    fs.mkdirSync(path.join(workspace, '.code-intel'), { recursive: true });
    fs.writeFileSync(
      path.join(workspace, '.code-intel', 'orchestration.json'),
      JSON.stringify({
        mcpServers: {
          'srv-1': { command: 'npx', args: ['-y', 'server-filesystem'] },
          'srv-2': { command: 'npx', args: ['-y', 'server-filesystem'] },
        },
      }),
    );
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

  const get = (token: string, name: string) =>
    app.request(`/api/mcp-servers/${name}`, { headers: headers(token) });

  const list = (token: string) => app.request('/api/mcp-servers', { headers: headers(token) });

  const put = (token: string, name: string, body: unknown) =>
    app.request(`/api/mcp-servers/${name}`, {
      method: 'PUT',
      headers: headers(token),
      body: JSON.stringify(body),
    });

  const del = (token: string, name: string) =>
    app.request(`/api/mcp-servers/${name}`, { method: 'DELETE', headers: headers(token) });

  const post = (token: string, body: unknown) =>
    app.request('/api/mcp-servers', {
      method: 'POST',
      headers: headers(token),
      body: JSON.stringify(body),
    });

  it('rejects a GET of a server outside the scope with 403', async () => {
    const res = await get(scopedToken, 'srv-2');
    expect(res.status).toBe(403);
  });

  it('still allows a GET of a server inside the scope', async () => {
    const res = await get(scopedToken, 'srv-1');
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ name: 'srv-1' });
  });

  it('rejects an UPDATE of a server outside the scope and keeps the config unchanged', async () => {
    const res = await put(scopedToken, 'srv-2', { disabled: true });
    expect(res.status).toBe(403);
    const config = JSON.parse(fs.readFileSync(path.join(workspace, '.code-intel', 'orchestration.json'), 'utf-8'));
    expect(config.mcpServers['srv-2'].disabled).toBeUndefined();
  });

  it('rejects a DELETE of a server outside the scope and keeps the config', async () => {
    const res = await del(scopedToken, 'srv-2');
    expect(res.status).toBe(403);
    const config = JSON.parse(fs.readFileSync(path.join(workspace, '.code-intel', 'orchestration.json'), 'utf-8'));
    expect(config.mcpServers['srv-2']).toBeDefined();
  });

  it('filters the LIST to the servers inside the scope', async () => {
    const res = await list(scopedToken);
    expect(res.status).toBe(200);
    const body = (await res.json()) as { servers: Array<{ name: string }> };
    expect(body.servers.map((server) => server.name)).toEqual(['srv-1']);
  });

  it('rejects a CREATE from a server-scoped role with 403', async () => {
    const res = await post(scopedToken, { name: 'srv-3', command: 'npx', args: ['-y', 'server-filesystem'] });
    expect(res.status).toBe(403);
    const config = JSON.parse(fs.readFileSync(path.join(workspace, '.code-intel', 'orchestration.json'), 'utf-8'));
    expect(config.mcpServers['srv-3']).toBeUndefined();
  });

  it('does not restrict a role whose scope is the wildcard', async () => {
    expect((await get(wildcardToken, 'srv-2')).status).toBe(200);
    expect((await list(wildcardToken)).status).toBe(200);
  });

  it('does not restrict a role without an allowedServers scope', async () => {
    expect((await get(unscopedToken, 'srv-2')).status).toBe(200);
    const body = (await (await list(unscopedToken)).json()) as { servers: Array<{ name: string }> };
    expect(body.servers.map((server) => server.name)).toEqual(['srv-1', 'srv-2']);
  });
});
