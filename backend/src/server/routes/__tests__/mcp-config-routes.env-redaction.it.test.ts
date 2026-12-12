/**
 * SA4E-445 NEW-01 — the file-based `/api/mcp-servers/:name` read model must not
 * return the per-server `env` map in clear.
 *
 * The handler spread the whole `ServerConfig` into the response, so the child
 * server's credentials were readable by every `MCP_ACCESS` holder. The READ
 * model now masks every value (`{ "MCP_SERVER_TOKEN": "***" }`); the persisted
 * config keeps the REAL values and `buildChildEnv` still forwards them to the
 * child process.
 *
 * Uses the REAL createConfiguredApp (middleware stack + MCP config routes).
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
import { buildChildEnv } from '../../../modules/orchestration/health/child-env.js';
import type { McpClientManager } from '../../../modules/orchestration/McpClientManager.js';
import type { IModule } from '../../../types/module.js';

const SERVER_NAME = 'file-env-redaction-server';
const SECRET = 'super-secret-file-token';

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

describe('SA4E-445 NEW-01: /api/mcp-servers/:name masks the env map', () => {
  let app: Hono;
  let token: string;
  let workspace: string;

  beforeAll(async () => {
    await initAdapters();
    const admin = await getUserByUsername('admin');
    const session = await createSession(admin!.userId, 'TestDevice', '127.0.0.1');
    token = session.token;
  });

  beforeEach(() => {
    workspace = fs.mkdtempSync(path.join(os.tmpdir(), 'sa4e-445-file-env-'));
    fs.mkdirSync(path.join(workspace, '.code-intel'), { recursive: true });
    fs.writeFileSync(
      path.join(workspace, '.code-intel', 'orchestration.json'),
      JSON.stringify({
        mcpServers: {
          [SERVER_NAME]: { command: 'npx', args: ['-y', 'server-filesystem'], env: { MCP_SERVER_TOKEN: SECRET } },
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

  const headers = (): Record<string, string> => ({
    Authorization: `Bearer ${token}`,
    'Content-Type': 'application/json',
  });

  it('masks the env in the by-id response', async () => {
    const res = await app.request(`/api/mcp-servers/${SERVER_NAME}`, { headers: headers() });
    expect(res.status).toBe(200);
    const raw = await res.text();
    expect(raw).not.toContain(SECRET);
    const body = JSON.parse(raw) as { env: Record<string, string> };
    expect(body.env).toEqual({ MCP_SERVER_TOKEN: '***' });
  });

  it('keeps the REAL value persisted in the config file', () => {
    const raw = fs.readFileSync(path.join(workspace, '.code-intel', 'orchestration.json'), 'utf-8');
    const config = JSON.parse(raw) as { mcpServers: Record<string, { env: Record<string, string> }> };
    expect(config.mcpServers[SERVER_NAME].env).toEqual({ MCP_SERVER_TOKEN: SECRET });
  });

  it('keeps forwarding the REAL value to the child process (buildChildEnv)', () => {
    const raw = fs.readFileSync(path.join(workspace, '.code-intel', 'orchestration.json'), 'utf-8');
    const config = JSON.parse(raw) as { mcpServers: Record<string, { env: Record<string, string> }> };
    const childEnv = buildChildEnv(config.mcpServers[SERVER_NAME].env);
    expect(childEnv.MCP_SERVER_TOKEN).toBe(SECRET);
  });
});
