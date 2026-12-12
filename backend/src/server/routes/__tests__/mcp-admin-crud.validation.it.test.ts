/**
 * SA4E-445 RES-02 — admin CRUD route for MCP server configs.
 *
 * The admin CRUD route enforced the MCP_MANAGE permission but NOT the command
 * allowlist, and it called `clientManager.connectServer(...)` IMMEDIATELY
 * after the INSERT — so a non-allowlisted command was spawned right away.
 *
 * Uses the REAL admin router + REAL admin SQLite DB. Only the child-process
 * launcher is stubbed (it records the calls instead of spawning a process).
 */
import { describe, it, expect, beforeAll, beforeEach } from 'vitest';
import { Hono } from 'hono';
import { ModuleRegistry } from '../../../modules/ModuleRegistry.js';
import { silentLogger } from '../../../__tests__/sa4e-testkit.js';
import { getDbAdapter, initAdapters } from '../../../admin/admin-db.js';
import { ensureSa4e215Tables } from '../../../database/schema-registry/ensure-sa4e-215.js';
import { createAdminRoute } from '../admin.js';
import type { McpClientManager } from '../../../modules/orchestration/McpClientManager.js';
import type { IModule } from '../../../types/module.js';

const ADMIN_PASSWORD = process.env.ADMIN_INITIAL_PASSWORD || 'test-admin-pw-01';

interface ConnectCall {
  name: string;
  command?: string;
}

let connectCalls: ConnectCall[] = [];

function stubClientManager(): McpClientManager {
  return {
    connectServer: async (name: string, config: { command?: string }) => {
      connectCalls.push({ name, command: config.command });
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

async function countRows(name: string): Promise<number> {
  const row = await getDbAdapter().getAsync<{ cnt: number }>(
    'SELECT COUNT(*) as cnt FROM mcp_servers WHERE name = ?',
    [name],
  );
  return row?.cnt ?? 0;
}

describe('SA4E-445 RES-02: /api/admin/mcp/servers validation', () => {
  let app: Hono;
  let token: string;

  beforeAll(async () => {
    await initAdapters();
    await ensureSa4e215Tables();
  });

  beforeEach(async () => {
    connectCalls = [];
    const registry = new ModuleRegistry(silentLogger());
    registry.register(stubOrchestrationModule());
    app = new Hono();
    app.route('/', createAdminRoute(silentLogger(), registry));

    const login = await app.request('/api/admin/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'admin', password: ADMIN_PASSWORD }),
    });
    const body = (await login.json()) as { token: string };
    token = body.token;
  });

  const headers = (): Record<string, string> => ({
    Authorization: `Bearer ${token}`,
    'Content-Type': 'application/json',
  });

  const post = (body: unknown) =>
    app.request('/api/admin/mcp/servers', {
      method: 'POST',
      headers: headers(),
      body: JSON.stringify(body),
    });

  const put = (id: string, body: unknown) =>
    app.request(`/api/admin/mcp/servers/${id}`, {
      method: 'PUT',
      headers: headers(),
      body: JSON.stringify(body),
    });

  it('rejects a non-allowlisted command with 400, does NOT write and does NOT connect', async () => {
    const res = await post({ name: 'admin-evil', command: 'curl' });
    expect(res.status).toBe(400);
    expect(await countRows('admin-evil')).toBe(0);
    expect(connectCalls).toEqual([]);
  });

  it('rejects a config.env that overrides PATH with 400 and does NOT connect', async () => {
    const res = await post({ name: 'admin-hijack', command: 'npx', env: { PATH: 'C:/attacker/bin' } });
    expect(res.status).toBe(400);
    expect(await countRows('admin-hijack')).toBe(0);
    expect(connectCalls).toEqual([]);
  });

  it('accepts an allowlisted command and connects it', async () => {
    const res = await post({ name: 'admin-good', command: 'npx', args: ['-y', 'server-filesystem'] });
    expect(res.status).toBe(201);
    expect(await countRows('admin-good')).toBe(1);
    expect(connectCalls.map((call) => call.command)).toEqual(['npx']);
  });

  it('rejects a PUT that smuggles a non-allowlisted command and keeps the row unchanged', async () => {
    const row = await getDbAdapter().getAsync<{ server_id: string }>(
      'SELECT server_id FROM mcp_servers WHERE name = ?',
      ['admin-good'],
    );
    connectCalls = [];
    const res = await put(row!.server_id, { command: 'curl' });
    expect(res.status).toBe(400);
    expect(connectCalls).toEqual([]);
    const after = await getDbAdapter().getAsync<{ command: string }>(
      'SELECT command FROM mcp_servers WHERE server_id = ?',
      [row!.server_id],
    );
    expect(after?.command).toBe('npx');
  });
});
