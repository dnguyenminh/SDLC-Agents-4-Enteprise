/**
 * SA4E-445 SEC-01 / SEC-02 (HIGH-01) — integration tests for the guarded
 * /api/mcp-servers REST API.
 *
 * Uses the REAL createConfiguredApp (middleware stack + MCP config routes) and
 * the REAL admin SQLite DB, so the session guard and the command allowlist are
 * exercised end to end — no mocked routing and no mocked session store.
 */
import { describe, it, expect, beforeAll, beforeEach } from 'vitest';
import type { Hono } from 'hono';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { ModuleRegistry } from '../../../modules/ModuleRegistry.js';
import { silentLogger } from '../../../__tests__/sa4e-testkit.js';
import { createSession, getUserByUsername, initAdapters } from '../../../admin/admin-db.js';
import { createConfiguredApp } from '../../HttpRouteRegistrar.js';
import { McpConfigService } from '../../../modules/orchestration/McpConfigService.js';
import type { McpClientManager } from '../../../modules/orchestration/McpClientManager.js';
import type { IModule } from '../../../types/module.js';

function stubClientManager(): McpClientManager {
  return {
    // Mirrors a real spawn failure: the route logs it and reports 'disconnected'.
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

describe('SA4E-445 HIGH-01: /api/mcp-servers authentication', () => {
  let app: Hono;
  let token: string;

  beforeAll(async () => {
    await initAdapters();
    const admin = await getUserByUsername('admin');
    const session = await createSession(admin!.userId, 'TestDevice', '127.0.0.1');
    token = session.token;
  });

  beforeEach(() => {
    const workspace = fs.mkdtempSync(path.join(os.tmpdir(), 'sa4e-445-app-'));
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

  const authHeaders = (): Record<string, string> => ({
    Authorization: `Bearer ${token}`,
    'Content-Type': 'application/json',
  });

  it('rejects GET /api/mcp-servers without a session with 401', async () => {
    const res = await app.request('/api/mcp-servers');
    expect(res.status).toBe(401);
  });

  it('rejects POST /api/mcp-servers without a session with 401', async () => {
    const res = await app.request('/api/mcp-servers', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'evil', command: 'npx' }),
    });
    expect(res.status).toBe(401);
  });

  it('rejects a request with an unknown bearer token with 401', async () => {
    const res = await app.request('/api/mcp-servers', {
      headers: { Authorization: 'Bearer not-a-real-session-token' },
    });
    expect(res.status).toBe(401);
  });

  it('allows GET /api/mcp-servers with a valid session', async () => {
    const res = await app.request('/api/mcp-servers', { headers: authHeaders() });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ servers: [] });
  });

  it('allows POST /api/mcp-servers with a valid session and an allowlisted command', async () => {
    const res = await app.request('/api/mcp-servers', {
      method: 'POST',
      headers: authHeaders(),
      body: JSON.stringify({ name: 'files', command: 'npx', args: ['-y', 'server-filesystem'] }),
    });
    expect(res.status).toBe(201);
    expect(await res.json()).toMatchObject({ name: 'files', status: 'disconnected' });
  });
});

describe('SA4E-445 HIGH-01: /api/mcp-servers command allowlist', () => {
  let app: Hono;
  let token: string;

  beforeAll(async () => {
    await initAdapters();
    const admin = await getUserByUsername('admin');
    const session = await createSession(admin!.userId, 'TestDevice', '127.0.0.1');
    token = session.token;
  });

  beforeEach(() => {
    const workspace = fs.mkdtempSync(path.join(os.tmpdir(), 'sa4e-445-app-'));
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

  const post = (body: unknown) =>
    app.request('/api/mcp-servers', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
    });

  it('rejects a non-allowlisted command with 400 and the validation error', async () => {
    const res = await post({ name: 'curl-server', command: 'curl' });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({
      error: 'Validation failed',
      details: [{ field: 'command', message: 'Command is not in the allowed list' }],
    });
  });

  it('rejects cmd.exe and /bin/sh with 400', async () => {
    const cmdRes = await post({ name: 'cmd-server', command: 'cmd.exe' });
    expect(cmdRes.status).toBe(400);
    const shRes = await post({ name: 'sh-server', command: '/bin/sh' });
    expect(shRes.status).toBe(400);
  });

  it('rejects args that smuggle a shell with 400', async () => {
    const res = await post({ name: 'shell-arg', command: 'npx', args: ['-c', 'whoami'] });
    expect(res.status).toBe(400);
    const body = (await res.json()) as { details: Array<{ field: string; message: string }> };
    expect(body.details).toContainEqual({
      field: 'args',
      message: 'Arguments must not invoke another shell',
    });
  });

  it('accepts an allowlisted command with 201', async () => {
    const res = await post({ name: 'npx-server', command: 'npx', args: ['-y', 'server-filesystem'] });
    expect(res.status).toBe(201);
  });
});
