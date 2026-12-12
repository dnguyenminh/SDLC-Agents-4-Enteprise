/**
 * SA4E-445 NEW-01 — the admin MCP server LIST route must not read the
 * per-server `env` map back in clear.
 *
 * The admin read model used to spread the persisted `env` column verbatim into
 * the response, so every MCP server credential of the deployment was readable
 * through the admin UI API. The READ model now masks every value
 * (`{ "MCP_SERVER_TOKEN": "***" }`); the SPAWN path (restart) keeps the REAL
 * values because the child process needs them.
 *
 * Uses the REAL admin router and the REAL admin SQLite DB.
 */
import { describe, it, expect, beforeAll, beforeEach } from 'vitest';
import { Hono } from 'hono';
import { ModuleRegistry } from '../../../../modules/ModuleRegistry.js';
import { silentLogger } from '../../../../__tests__/sa4e-testkit.js';
import { getDbAdapter, initAdapters } from '../../../../admin/admin-db.js';
import { ensureSa4e215Tables } from '../../../../database/schema-registry/ensure-sa4e-215.js';
import { createAdminRoute } from '../../admin.js';
import type { McpClientManager } from '../../../../modules/orchestration/McpClientManager.js';
import type { IModule } from '../../../../types/module.js';

const ADMIN_PASSWORD = process.env.ADMIN_INITIAL_PASSWORD || 'test-admin-pw-01';
const PROJECT = 'prj-sa4e-445-admin-env';
const SERVER_NAME = 'admin-env-redaction-server';
const SECRET = 'super-secret-admin-token';

function stubClientManager(): McpClientManager {
  return {
    connectServer: async () => undefined,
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

describe('SA4E-445 NEW-01: /api/admin/mcp/servers masks the env map', () => {
  let app: Hono;
  let token: string;

  beforeAll(async () => {
    await initAdapters();
    await ensureSa4e215Tables();
    await getDbAdapter().runAsync(
      'INSERT INTO project_registry (project_id, display_name) VALUES (?, ?) ON CONFLICT DO NOTHING',
      [PROJECT, 'SA4E-445 Admin Env Test'],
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
       VALUES (?, ?, ?, 'stdio', 'npx', '["-y","server-filesystem"]', ?, 0, ?, ?)`,
      ['admin-env-srv', PROJECT, SERVER_NAME, JSON.stringify({ MCP_SERVER_TOKEN: SECRET }), now, now],
    );

    const login = await app.request('/api/admin/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'admin', password: ADMIN_PASSWORD }),
    });
    const body = (await login.json()) as { token: string };
    token = body.token;
  });

  it('masks the env of every listed server', async () => {
    const res = await app.request('/api/admin/mcp/servers', {
      headers: { Authorization: `Bearer ${token}` },
    });
    expect(res.status).toBe(200);
    const raw = await res.text();
    expect(raw).not.toContain(SECRET);
    const body = JSON.parse(raw) as { servers: Array<{ id: string; env: Record<string, string> }> };
    const server = body.servers.find((entry) => entry.id === SERVER_NAME);
    expect(server).toBeDefined();
    expect(server?.env).toEqual({ MCP_SERVER_TOKEN: '***' });
  });

  it('keeps the REAL value persisted in the DB column', async () => {
    const row = await getDbAdapter().getAsync<{ env: string }>(
      'SELECT env FROM mcp_servers WHERE name = ?', [SERVER_NAME],
    );
    expect(JSON.parse(row!.env)).toEqual({ MCP_SERVER_TOKEN: SECRET });
  });
});
