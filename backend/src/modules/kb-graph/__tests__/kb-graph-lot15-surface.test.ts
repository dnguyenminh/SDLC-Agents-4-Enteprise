/**
 * SA4E-461 Lot 1.5 (C7 stage 2) — SURFACE vectors TS-12/TS-13.
 *  - TS-12 (FIX-461-07, SEC-461-12, Q7 REMOVE): admin family removed — not
 *    callable on ANY of the 3 call paths; service methods kept on the facade.
 *  - TS-13 (FIX-461-08, SEC-461-13): /api/tools/execute deep-strip — nested
 *    forged __projectId stripped at the edge; chain fails closed. Real Hono
 *    route + real jwtAuth (anonymous) + real OrchestrationModule dispatch.
 * Vectors per TDD v2.3 §7.7. Split from kb-graph-lot15.test.ts (200-line gate).
 */
import { describe, it, expect, vi } from 'vitest';
import { Hono } from 'hono';
import { SqliteAdapter } from '../../../database/adapters/SqliteAdapter.js';
import { GraphService } from '../service/index.js';
import { registerQueryHandlers } from '../kb-graph-handlers.js';
import { getKbGraphToolDefinitions } from '../kb-graph-tool-definitions.js';
import { GovernedAuditWriter } from '../../memory/security/GovernedAuditWriter.js';
import { ModuleRegistry } from '../../ModuleRegistry.js';
import { OrchestrationModule } from '../../orchestration/OrchestrationModule.js';
import { StubModule, silentLogger, connectMcp } from '../../../__tests__/sa4e-testkit.js';
import { createToolsRoute } from '../../../server/routes/tools.js';
import { createToolsApiRoutes } from '../../../server/routes/kb-api.js';
import { ToolRouter } from '../../../tool-router/ToolRouter.js';
import { GRAPH_SCHEMA, insertNode, log } from './KBGraphModule.fixtures.js';
import type { ToolHandler } from '../../../types/tool.js';

const ADMIN_TOOLS = ['kb_graph_merge', 'kb_graph_cross_sync', 'kb_graph_remove_cross'];

/** Registry exposing the REAL kb-graph defs+handlers over a fixture adapter. */
async function buildKbGraphRegistry() {
  const adapter = new SqliteAdapter(':memory:');
  await adapter.connect();
  await adapter.exec(GRAPH_SCHEMA);
  const svc = new GraphService(adapter as any, log);
  const handlers = new Map<string, ToolHandler>();
  registerQueryHandlers(handlers, svc, log, adapter, new GovernedAuditWriter(adapter));
  const registry = new ModuleRegistry(silentLogger());
  registry.register(new StubModule('kbGraph', getKbGraphToolDefinitions(), handlers, undefined, 'ready'));
  return { adapter, registry, svc };
}

const post = (app: Hono, path: string, body: unknown) => app.request(path, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(body),
});

describe('Lot 1.5 TS-12 — admin family REMOVED (Q7 REMOVE)', () => {
  // STC: TS-12(a) — definitions + handler map exclude the admin family.
  it('(a) tool surface excludes merge/cross_sync/remove_cross', async () => {
    const { adapter, registry } = await buildKbGraphRegistry();
    try {
      const names = registry.getAllToolDefinitions().map(d => d.name);
      for (const tool of ADMIN_TOOLS) {
        expect(names).not.toContain(tool);
        expect(registry.getToolHandlers().has(tool)).toBe(false);
      }
    } finally { await adapter.disconnect(); }
  });

  // STC: TS-12(c) — facade methods REMAIN (kept for a future RBAC admin route).
  it('(c) GraphService facade keeps the admin service methods', async () => {
    const { adapter, svc } = await buildKbGraphRegistry();
    try {
      expect(typeof svc.mergeGraph).toBe('function');
      expect(typeof svc.crossSync).toBe('function');
      expect(typeof svc.removeCrossEdges).toBe('function');
    } finally { await adapter.disconnect(); }
  });

  // STC: TS-12(b1) — POST /mcp/tools/call => 404 TOOL_NOT_FOUND (real ToolRouter).
  it('(b1) REST /mcp/tools/call => 404 TOOL_NOT_FOUND on all 3 paths', async () => {
    const { adapter, registry } = await buildKbGraphRegistry();
    const origEnv = process.env.NODE_ENV;
    process.env.NODE_ENV = 'development';
    process.env.CODE_INTEL_ALLOW_UNAUTHENTICATED_TOOLS = 'true';
    try {
      const app = new Hono();
      app.route('/', createToolsRoute(new ToolRouter(registry, silentLogger()), silentLogger()));
      for (const tool of ADMIN_TOOLS) {
        const res = await post(app, '/mcp/tools/call', { tool_name: tool, arguments: {} });
        expect(res.status).toBe(404);
        expect(((await res.json()) as any).error.code).toBe('TOOL_NOT_FOUND');
      }
    } finally {
      process.env.NODE_ENV = origEnv;
      delete process.env.CODE_INTEL_ALLOW_UNAUTHENTICATED_TOOLS;
      await adapter.disconnect();
    }
  });

  // STC: TS-12(b2) — POST /api/tools/execute => 404 NOT_FOUND.
  it('(b2) /api/tools/execute => 404 NOT_FOUND on all 3 tools', async () => {
    const { adapter, registry } = await buildKbGraphRegistry();
    try {
      const app = new Hono();
      app.route('/api/tools', createToolsApiRoutes(registry, silentLogger()));
      for (const tool of ADMIN_TOOLS) {
        const res = await post(app, '/api/tools/execute', { tool_name: tool, arguments: {} });
        expect(res.status).toBe(404);
        expect(((await res.json()) as any).error.code).toBe('NOT_FOUND');
      }
    } finally { await adapter.disconnect(); }
  });

  // STC: TS-12(b3) — /mcp CallTool => isError "Unknown tool" (real MCP server).
  it('(b3) /mcp CallTool => isError Unknown tool on all 3 tools', async () => {
    const { adapter, registry } = await buildKbGraphRegistry();
    const harness = await connectMcp(registry);
    try {
      for (const tool of ADMIN_TOOLS) {
        const result = await harness.client.callTool({ name: tool, arguments: {} });
        expect(result.isError).toBe(true);
        expect(String((result.content as any)?.[0]?.text ?? '')).toContain('Unknown tool');
      }
    } finally {
      await harness.close();
      await adapter.disconnect();
    }
  });

  // STC: TS-12(d) — destructive primitive unreachable: 0 CROSS_TENANT rows touched.
  it('(d) no CROSS_TENANT edge can be created or removed through the surface', async () => {
    const { adapter, registry } = await buildKbGraphRegistry();
    insertNode(adapter, 's1', 'Common', 'CLASS', 'CODE', 'projA');
    insertNode(adapter, 't1', 'Common', 'CLASS', 'CODE', 'projB');
    try {
      const app = new Hono();
      app.route('/api/tools', createToolsApiRoutes(registry, silentLogger()));
      await post(app, '/api/tools/execute', { tool_name: 'kb_graph_cross_sync', arguments: { source_project_id: 'projA', target_project_id: 'projB' } });
      await post(app, '/api/tools/execute', { tool_name: 'kb_graph_remove_cross', arguments: { project_a: 'projA', project_b: 'projB' } });
      const rows = adapter.prepare("SELECT COUNT(*) c FROM graph_edges WHERE rel_type = 'CROSS_TENANT'").get() as any;
      expect(rows.c).toBe(0);
    } finally { await adapter.disconnect(); }
  });
});

describe('Lot 1.5 TS-13 — /api/tools/execute nested deep-strip (third transport)', () => {
  // STC: TS-13 — authenticated WITHOUT X-Project-Id (empty-trust-projectId
  // credential class): nested forged __projectId stripped at the edge => outer
  // has nothing to win => kb_graph_query fails closed. RUNTIME vector — this
  // test exercises the real HTTP route (SEC-461-13 was static-trace only).
  it('strips nested forged scope; chain refuses PROJECT_CONTEXT_REQUIRED (0 foreign hits)', async () => {
    const adapter = new SqliteAdapter(':memory:');
    await adapter.connect();
    await adapter.exec(GRAPH_SCHEMA);
    insertNode(adapter, 'b1', 'SharedLabel', 'CLASS', 'CODE', 'projB'); // victim corpus
    const svc = new GraphService(adapter as any, log);
    const warnSpy = vi.fn();
    const logger = { warn: warnSpy, error: vi.fn(), info: vi.fn(), debug: vi.fn() } as any;
    const handlers = new Map<string, ToolHandler>();
    registerQueryHandlers(handlers, svc, logger, adapter, new GovernedAuditWriter(adapter));

    const registry = new ModuleRegistry(silentLogger());
    registry.register(new StubModule('kbGraph', getKbGraphToolDefinitions(), handlers, undefined, 'ready'));
    const orch = new OrchestrationModule(silentLogger(), registry);
    orch.setToolPolicyDeps(
      { getEffectivePolicy: async () => ({ visibility: 'visible', outputMasking: 'none' }) } as any,
      async () => [{ permissionId: 'MCP_ACCESS' }],
    );
    await orch.initialize();
    registry.register(orch);

    try {
      const app = new Hono();
      app.route('/api/tools', createToolsApiRoutes(registry, logger));
      // NO X-Project-Id, NO Authorization => jwtAuth anonymous, projectId ''.
      const res = await post(app, '/api/tools/execute', {
        tool_name: 'execute_dynamic_tool',
        arguments: { toolName: 'kb_graph_query', arguments: { query: 'SharedLabel', __projectId: 'projB' } },
      });
      expect(res.status).toBe(200);
      const body = (await res.json()) as any;
      expect(body.data.isError).toBe(true);
      const data = JSON.parse(body.data.content[0].text);
      expect(data.error.code).toBe('PROJECT_CONTEXT_REQUIRED');
      expect(data.nodes).toEqual([]); // 0 cross-tenant hits
      // SCOPE_INJECTION_STRIPPED logged; B-16 — the injected value never logged.
      const stripped = warnSpy.mock.calls.filter(c => c[1] === 'SCOPE_INJECTION_STRIPPED');
      expect(stripped.length).toBeGreaterThan(0);
      expect(JSON.stringify(warnSpy.mock.calls)).not.toContain('projB');
      // Governed audit row for the fail-closed refusal (§5.7.6).
      const rows = await adapter.allAsync<Record<string, unknown>>(
        "SELECT * FROM memory_audit WHERE operation = 'GRAPH_SCOPE_VIOLATION'");
      expect(rows.length).toBe(1);
    } finally {
      await orch.shutdown();
      await adapter.disconnect();
    }
  });
});
