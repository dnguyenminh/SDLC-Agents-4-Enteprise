/**
 * SA4E-445 NEW-13 — the admin MCP routes must honour the literal '*'
 * wildcard of `roleData.allowedServers` consistently.
 *
 * The restart route already honoured '*' (unrestricted) but the LIST / tool
 * toggle / logs routes treated '*' as a server NAME, so a role scoped to the
 * wildcard was refused everywhere. The shared scope helper
 * (server/routes/mcp/mcp-server-scope.ts) now implements the wildcard ONCE
 * and every admin helper reads it through that helper.
 *
 * The last test proves the control was NOT weakened: a role scoped to a
 * concrete server list is still refused on the same routes.
 */
import { describe, it, expect, beforeAll, beforeEach } from 'vitest';
import { Hono } from 'hono';
import { ModuleRegistry } from '../../../../modules/ModuleRegistry.js';
import { silentLogger } from '../../../../__tests__/sa4e-testkit.js';
import {
  getDbAdapter,
  initAdapters,
  createGroup,
  createUser,
  createSession,
} from '../../../../admin/admin-db.js';
import { ensureSa4e215Tables } from '../../../../database/schema-registry/ensure-sa4e-215.js';
import { createAdminRoute } from '../../admin.js';
import type { McpClientManager } from '../../../../modules/orchestration/McpClientManager.js';
import type { IModule } from '../../../../types/module.js';

const PROJECT = 'prj-sa4e-445-admin-wildcard';
const SERVER_NAME = 'wildcard-scope-server';
const UNIQUE = `${Date.now()}${Math.floor(Math.random() * 100000)}`;
let scopeCounter = 0;

function stubClientManager(): McpClientManager {
  return {
    connectServer: async () => undefined,
    disconnectServer: async () => undefined,
    isServerConnected: () => false,
    getServerToolCount: () => 0,
    getProxiedTools: () => [],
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

/** A filesystem-safe suffix for the group / user names of one scope. */
function scopeKey(allowedServers: string[]): string {
  return allowedServers.join('-').replace(/[^a-zA-Z0-9-]/g, '') || 'none';
}

/** Create a group + user + session whose MCP role scope is `allowedServers`. */
async function issueScopedToken(allowedServers: string[]): Promise<string> {
  const key = scopeKey(allowedServers);
  scopeCounter += 1;
  const roleData = { allowedServers };
  const group = await createGroup(`grp-new13-${UNIQUE}-${key}-${scopeCounter}`, [
    { permissionId: 'MCP_ACCESS', roleData },
    { permissionId: 'MCP_MANAGE', roleData },
  ]);
  const user = await createUser(
    `new13-${UNIQUE}-${key}-${scopeCounter}`, `new13-${UNIQUE}-${key}-${scopeCounter}@example.test`,
    'Passw0rd!23', group.accessGroupId,
  );
  const session = await createSession(user.userId);
  return session.token;
}

describe('SA4E-445 NEW-13: the admin MCP routes honour the allowedServers wildcard', () => {
  let app: Hono;

  beforeAll(async () => {
    await initAdapters();
    await ensureSa4e215Tables();
    await getDbAdapter().runAsync(
      'INSERT INTO project_registry (project_id, display_name) VALUES (?, ?) ON CONFLICT DO NOTHING',
      [PROJECT, 'SA4E-445 Admin Wildcard Test'],
    );
  });

  beforeEach(async () => {
    const registry = new ModuleRegistry(silentLogger());
    registry.register(stubOrchestrationModule());
    app = new Hono();
    app.route('/', createAdminRoute(silentLogger(), registry));

    const now = new Date().toISOString();
    await getDbAdapter().runAsync(
      'DELETE FROM mcp_servers WHERE project_id = ? AND name = ?', [PROJECT, SERVER_NAME],
    );
    await getDbAdapter().runAsync(
      `INSERT INTO mcp_servers
         (server_id, project_id, name, transport_type, command, args, env, disabled, created_at, updated_at)
       VALUES (?, ?, ?, 'stdio', 'npx', '["-y","server-filesystem"]', '{}', 0, ?, ?)`,
      [`new13-srv-${UNIQUE}`, PROJECT, SERVER_NAME, now, now],
    );
  });

  it('lists the servers for a wildcard-scoped role', async () => {
    const token = await issueScopedToken(['*']);
    const res = await app.request('/api/admin/mcp/servers', {
      headers: { Authorization: `Bearer ${token}` },
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { servers: Array<{ id: string }> };
    expect(body.servers.map((entry) => entry.id)).toContain(SERVER_NAME);
  });

  it('toggles a tool for a wildcard-scoped role', async () => {
    const token = await issueScopedToken(['*']);
    const res = await app.request(`/api/admin/mcp/servers/${SERVER_NAME}/tools/read_file/toggle`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ enabled: false }),
    });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ success: true, serverId: SERVER_NAME });
  });

  it('returns the logs for a wildcard-scoped role', async () => {
    const token = await issueScopedToken(['*']);
    const res = await app.request(`/api/admin/mcp/servers/${SERVER_NAME}/logs`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ serverId: SERVER_NAME });
  });

  it('restarts a server for a wildcard-scoped role (the unchanged semantics)', async () => {
    const token = await issueScopedToken(['*']);
    const res = await app.request(`/api/admin/mcp/servers/${SERVER_NAME}/restart`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
    });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ success: true });
  });

  it('still refuses a server outside a non-wildcard scope', async () => {
    const token = await issueScopedToken(['some-other-server']);
    const res = await app.request(`/api/admin/mcp/servers/${SERVER_NAME}/tools/read_file/toggle`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ enabled: false }),
    });
    expect(res.status).toBe(403);
  });
});
