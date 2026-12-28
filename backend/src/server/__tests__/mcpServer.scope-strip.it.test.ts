/**
 * SA4E-461 FIX-461-02 point 4 (v2.2 — closes SEC-461-08 on the /mcp transport).
 *
 * The MCP CallTool handler must deep-strip caller-supplied reserved scope keys
 * BEFORE any stamp — same as the REST edge. Real getMcpServer + in-process client.
 *  - TS-5b: NO X-Project-Id (projectContext undefined) => forged scope keys are
 *    stripped and NOTHING is stamped => downstream sees no scope => fail-closed.
 *  - With projectContext => trusted keys OVERWRITE any forged top-level keys.
 *  - Nested injection via execute_dynamic_tool is stripped at the edge (TS-3/TS-4).
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { ModuleRegistry } from '../../modules/ModuleRegistry.js';
import { OrchestrationModule } from '../../modules/orchestration/OrchestrationModule.js';
import {
  StubModule, def, silentLogger, connectMcp, makeTempDb, type McpHarness, type TempDb,
} from '../../__tests__/sa4e-testkit.js';

/** Registry with a capturing code_search handler (+ optional orchestration). */
async function buildRegistry(withOrchestration: boolean, engine: TempDb['engine']) {
  const registry = new ModuleRegistry(silentLogger());
  const handlers = new Map();
  const capture: { args?: Record<string, unknown> } = {};
  handlers.set('code_search', async (a: Record<string, unknown>) => {
    capture.args = a;
    return { content: [{ type: 'text', text: 'ok' }], isError: false };
  });
  registry.register(new StubModule('memory', [def('code_search', 'memory')], handlers, engine, 'ready'));
  if (withOrchestration) {
    const orch = new OrchestrationModule(silentLogger(), registry);
    orch.setToolPolicyDeps(
      { getEffectivePolicy: async () => ({ visibility: 'visible', outputMasking: 'none' }) } as any,
      async () => [{ permissionId: 'MCP_ACCESS' }],
    );
    await orch.initialize();
    registry.register(orch);
  }
  return { registry, capture };
}

describe('MCP CallTool edge strip — top-level forgery', () => {
  let harness: McpHarness;
  let ctx: TempDb;
  let capture: { args?: Record<string, unknown> };

  beforeEach(async () => { ctx = await makeTempDb(); });
  afterEach(async () => { await harness.close(); await ctx.close(); });

  it('overwrites forged top-level scope keys with the trusted stamp (header present)', async () => {
    const r = await buildRegistry(false, ctx.engine);
    capture = r.capture;
    harness = await connectMcp(r.registry, { projectId: 'projA', userId: 'userA' });
    await harness.client.callTool({
      name: 'code_search',
      arguments: { query: 'q', _projectContext: { projectId: 'projB' }, __projectId: 'projB', __userId: 'attacker' },
    });
    expect(capture.args!.__projectId).toBe('projA');
    expect(capture.args!.__userId).toBe('userA');
    expect(capture.args!._projectContext).toMatchObject({ projectId: 'projA' });
    expect(capture.args!.query).toBe('q');
  });

  // TS-5b: no X-Project-Id => projectContext undefined => stripped, nothing stamped.
  it('TS-5b: strips forged scope keys and stamps nothing when no project context', async () => {
    const r = await buildRegistry(false, ctx.engine);
    capture = r.capture;
    harness = await connectMcp(r.registry); // NO projectContext
    await harness.client.callTool({
      name: 'code_search',
      arguments: { query: 'q', _projectContext: { projectId: 'projB' }, __projectId: 'projB' },
    });
    expect(capture.args!._projectContext).toBeUndefined();
    expect(capture.args!.__projectId).toBeUndefined();
    expect(capture.args!.query).toBe('q'); // non-scope args preserved
  });
});

describe('MCP CallTool edge strip — nested injection via execute_dynamic_tool', () => {
  let harness: McpHarness;
  let ctx: TempDb;
  let capture: { args?: Record<string, unknown> };

  beforeEach(async () => { ctx = await makeTempDb(); });
  afterEach(async () => { await harness.close(); await ctx.close(); });

  const nested = {
    toolName: 'code_search',
    arguments: { query: 'q', __projectId: 'projB', _projectContext: { projectId: 'projB' } },
  };

  // TS-3/TS-4 at the edge: nested scope keys are stripped; no stamp => fail-closed.
  it('strips nested scope keys and stamps nothing when no project context (TS-5b nested)', async () => {
    const r = await buildRegistry(true, ctx.engine);
    capture = r.capture;
    harness = await connectMcp(r.registry); // NO projectContext
    await harness.client.callTool({ name: 'execute_dynamic_tool', arguments: nested });
    expect(capture.args!.__projectId).toBeUndefined();
    expect(capture.args!._projectContext).toBeUndefined();
    expect(capture.args!.query).toBe('q');
  });

  // With trusted context: edge strip removes nested keys, outer stamp propagates (outer-wins).
  it('propagates the trusted outer scope over stripped nested keys (header present)', async () => {
    const r = await buildRegistry(true, ctx.engine);
    capture = r.capture;
    harness = await connectMcp(r.registry, { projectId: 'projA', userId: 'userA' });
    await harness.client.callTool({ name: 'execute_dynamic_tool', arguments: nested });
    expect(capture.args!.__projectId).toBe('projA');
    expect(capture.args!._projectContext).toMatchObject({ projectId: 'projA' });
    expect(capture.args!.query).toBe('q');
  });
});
