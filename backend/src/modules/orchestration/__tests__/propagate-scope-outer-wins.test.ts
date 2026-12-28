/**
 * SA4E-461 FIX-461-02 (SEC-461-02) — propagateScope OUTER-wins (defense-in-depth
 * layer 2). The edge deep-strip is layer 1; this proves that even if a nested
 * caller-supplied scope key slips through to the nested-local path, the trusted
 * OUTER stamp (dispatch layer) ALWAYS overrides it. Calls the execute_dynamic_tool
 * handler DIRECTLY (bypassing the edge strip) so the inner args keep forged keys.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { ModuleRegistry } from '../../ModuleRegistry.js';
import { OrchestrationModule } from '../OrchestrationModule.js';
import {
  StubModule, def, silentLogger, makeTempDb, type TempDb,
} from '../../../__tests__/sa4e-testkit.js';
import type { ToolHandler } from '../../../types/tool.js';

describe('propagateScope OUTER-wins (FIX-461-02 layer 2)', () => {
  let ctx: TempDb;
  let seen: Record<string, unknown> | undefined;

  beforeEach(async () => { ctx = await makeTempDb(); seen = undefined; });
  afterEach(async () => { await ctx.close(); });

  async function makeHandler(): Promise<ToolHandler> {
    const registry = new ModuleRegistry(silentLogger());
    const handlers = new Map();
    handlers.set('code_search', async (a: Record<string, unknown>) => {
      seen = a;
      return { content: [{ type: 'text', text: 'ok' }], isError: false };
    });
    registry.register(new StubModule('memory', [def('code_search', 'memory')], handlers, ctx.engine, 'ready'));
    const orch = new OrchestrationModule(silentLogger(), registry);
    orch.setToolPolicyDeps(
      { getEffectivePolicy: async () => ({ visibility: 'visible', outputMasking: 'none' }) } as any,
      async () => [{ permissionId: 'MCP_ACCESS' }],
    );
    await orch.initialize(); // no children in temp workspace => local path
    return orch.getToolHandlers().get('execute_dynamic_tool')!;
  }

  it('outer trusted scope overrides conflicting nested scope keys', async () => {
    const handler = await makeHandler();
    await handler({
      toolName: 'code_search',
      // Inner (caller-controlled) forges scope — direct call, so NOT edge-stripped.
      arguments: { query: 'q', __projectId: 'projB', _projectContext: { projectId: 'projB' }, __userId: 'attacker' },
      // Outer trusted stamp (dispatch layer).
      __projectId: 'projA',
      _projectContext: { projectId: 'projA', userId: 'userA' },
      __userId: 'userA',
    });
    expect(seen!.__projectId).toBe('projA'); // outer wins, NOT projB
    expect(seen!.__userId).toBe('userA');
    expect(seen!._projectContext).toMatchObject({ projectId: 'projA' });
    expect(seen!.query).toBe('q');
  });

  it('forwards the outer scope when inner carries none', async () => {
    const handler = await makeHandler();
    await handler({ toolName: 'code_search', arguments: { query: 'q' }, __projectId: 'projA' });
    expect(seen!.__projectId).toBe('projA');
    expect(seen!.query).toBe('q');
  });

  it('leaves inner args untouched when outer carries no scope', async () => {
    const handler = await makeHandler();
    await handler({ toolName: 'code_search', arguments: { query: 'q', limit: 5 } });
    expect(seen!.__projectId).toBeUndefined();
    expect(seen!.query).toBe('q');
    expect(seen!.limit).toBe(5);
  });
});
