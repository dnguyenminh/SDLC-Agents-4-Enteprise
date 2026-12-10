import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { Hono } from 'hono';
import pino from 'pino';
import { createToolsRoute } from '../../src/server/routes/tools.js';
import { ModuleRegistry } from '../../src/modules/ModuleRegistry.js';
import { MemoryModule } from '../../src/modules/memory/MemoryModule.js';
import { OrchestrationModule } from '../../src/modules/orchestration/OrchestrationModule.js';
import { UtilityModule } from '../../src/modules/utility/UtilityModule.js';
import { ToolRouter } from '../../src/tool-router/ToolRouter.js';

const logger = pino({ level: 'silent' });

describe('SA4E-449 mem_sync_code structured response', () => {
  let app: Hono;
  let registry: ModuleRegistry;

  beforeEach(async () => {
    registry = new ModuleRegistry(logger);
    const memory = new MemoryModule(logger);
    registry.register(memory);
    registry.register(new OrchestrationModule(logger, registry));
    registry.register(new UtilityModule(logger));
    await registry.initializeAll();
    await memory.getEngine().getAdapter().execAsync(`
      CREATE TABLE IF NOT EXISTS index_operations (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        project_id TEXT NOT NULL,
        status TEXT NOT NULL,
        phase TEXT NOT NULL,
        current INTEGER NOT NULL DEFAULT 0,
        total INTEGER NOT NULL DEFAULT 0,
        current_file TEXT,
        started_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )
    `);
    app = new Hono();
    app.route('/', createToolsRoute(new ToolRouter(registry, logger), logger));
  });

  afterEach(async () => {
    await registry.shutdownAll();
  });

  async function invokeSync(): Promise<any> {
    const res = await app.request('/mcp/tools/call', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-API-Key': 'test-api-key-01',
        'X-Project-Id': 'test-proj',
      },
      body: JSON.stringify({ tool_name: 'mem_sync_code', arguments: {} }),
    });
    expect(res.status).toBe(200);
    const data = await res.json() as any;
    expect(data.content[0].type).toBe('text');
    return JSON.parse(data.content[0].text);
  }

  it('returns a structured status through the real MCP route', async () => {
    const parsed = await invokeSync();
    expect(['indexing', 'completed', 'error']).toContain(parsed.status);
  });

  it('returns symbolCount and the matching payload when completed', async () => {
    const parsed = await invokeSync();
    if (parsed.status === 'error') {
      expect(parsed.error).toEqual(expect.any(String));
      return;
    }
    if (parsed.status === 'indexing') {
      expect(parsed.pending).toEqual(expect.any(Number));
      return;
    }
    expect(parsed.symbolCount).toEqual(expect.any(Number));
    if (parsed.symbolCount > 0) expect(parsed.symbols).toBeDefined();
    else expect(parsed.reason).toBeDefined();
  });
});
