/**
 * Unit tests for MCP Bridge Extension (split from mcp-bridge-extension.test.ts).
 * SA4E-367 — buildMcpBridgeAgentTools registry + discovery pair + PBT.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import fc from 'fast-check';
import { createExecuteHandler, TOOLS, bridgeRequiresApproval, buildMcpBridgeAgentTools } from '../mcp-bridge-extension';
import { TOOL_ALLOWLIST, FIND_TOOL_NAME, isDiscoveryTool, stripAutoPinnedSchemaFields } from '../tool-definitions';
import type { McpBridge } from '../../../mcp/mcp-bridge';
import { asTools } from './mcp-bridge-extension.helpers';

// SA4E-367 (ported SA4E-364 UT-01..UT-18/PBT-01, extended to the discovery
// pair): default build = 4 concrete; opt-in === true adds find_tools +
// execute_dynamic_tool TOGETHER (6 tools). AC-3 asserts target the BUILT
// registry — never allowlist name strings (DISCOVERY_TOOLS trap).
describe('buildMcpBridgeAgentTools (SA4E-367 discovery pair)', () => {
  const CONCRETE = ['mem_search', 'mem_generate', 'mem_ingest', 'code_search', 'get_curated_context'];
  const PAIR = ['find_tools', 'execute_dynamic_tool'];
  let mockBridge: McpBridge;

  beforeEach(() => {
    mockBridge = { callTool: vi.fn() } as any;
  });

  it('default build returns exactly the 5 concrete tools (pair + hidden jira_get_issue absent)', () => {
    const tools = asTools(buildMcpBridgeAgentTools(mockBridge));
    expect(tools).toHaveLength(5);
    expect(tools.map((t) => t.name).sort())
      .toEqual(['code_search', 'get_curated_context', 'mem_generate', 'mem_ingest', 'mem_search']);
    expect(tools.map((t) => t.name)).not.toContain('jira_get_issue');
    for (const name of PAIR) expect(tools.map((t) => t.name)).not.toContain(name);
  });

  it('opt-in === true adds the pair TOGETHER (7 tools); non-true values stay at 5', () => {
    const opted = asTools(buildMcpBridgeAgentTools(mockBridge, { allowDynamicChaining: true }));
    expect(opted).toHaveLength(7);
    for (const name of PAIR) expect(opted.map((t) => t.name)).toContain(name);
    for (const notTrue of [false, 0, undefined]) {
      const names = asTools(buildMcpBridgeAgentTools(mockBridge, { allowDynamicChaining: notTrue as never }))
        .map((t) => t.name);
      for (const name of PAIR) expect(names).not.toContain(name);
      expect(names).toHaveLength(5);
    }
  });

  it('AgentTool shape with schema passthrough (same reference) from TOOLS', () => {
    const tools = asTools(buildMcpBridgeAgentTools(mockBridge, { allowDynamicChaining: true }));
    expect(tools).toHaveLength(7);
    for (const tool of tools) {
      const def = TOOLS.find((t) => t.name === tool.name)!;
      expect(def).toBeDefined();
      expect(typeof tool.execute).toBe('function');
      expect(tool.parameters).toBe(def.parameters); // toBe — same reference (BR-01)
      expect(tool.label).toBe(def.label);
      if (tool.name === 'find_tools') {
        expect(tool.description).toContain(def.description);
        expect(tool.description).toContain('Backend tool groups:');
        expect(tool.description).toMatch(/never inside execute_dynamic_tool/i);
      } else {
        expect(tool.description).toBe(def.description);
      }
    }
    expect(tools.find((t) => t.name === 'find_tools')?.label).toBe('Find Tools');
  });

  it('isDiscoveryTool covers exactly the pair; TOOL_ALLOWLIST has 6 legacy + 5 core engine tools (SEC condition 1)', () => {
    expect(isDiscoveryTool('find_tools')).toBe(true);
    expect(isDiscoveryTool('execute_dynamic_tool')).toBe(true);
    expect(isDiscoveryTool('code_search')).toBe(false);
    expect(FIND_TOOL_NAME).toBe('find_tools');
    // SA4E-445 v2.11: +get_module_context (read-only module context pipeline).
    expect(TOOL_ALLOWLIST.size).toBe(12);
    expect(TOOL_ALLOWLIST.has('get_module_context')).toBe(true);
    expect(TOOL_ALLOWLIST.has('find_tools')).toBe(false);
    expect(TOOL_ALLOWLIST.has('execute_dynamic_tool')).toBe(false);
  });

  it('find_tools approval is false (read-only discovery); execute_dynamic_tool keeps approval', () => {
    expect(bridgeRequiresApproval('find_tools')).toBe(false);
    expect(bridgeRequiresApproval('execute_dynamic_tool')).toBe(true);
  });

  // SA4E-445: the extension injects the model's context window into
  // read_code_block so the backend scales its read window (resolveMaxReadLines).
  describe('SA4E-445 context_length auto-injection', () => {
    const blockSchema = {
      type: 'object',
      properties: {
        file_path: { type: 'string' },
        start_line: { type: 'number' },
        end_line: { type: 'number' },
        session_id: { type: 'string' },
        index_snapshot_id: { type: 'string' },
      },
      required: ['file_path', 'start_line', 'end_line'],
    };

    it('injects context_length from BridgeOptions.contextLength', async () => {
      const callTool = vi.fn().mockResolvedValue('ok');
      const bridge = { callTool } as unknown as McpBridge;
      const handler = createExecuteHandler(bridge, 'read_code_block', blockSchema, {
        getEnginePin: () => ({ sessionId: 's1', indexSnapshotId: 'snap1' }) as never,
        contextLength: 16384,
      });
      await handler('id-cl1', { file_path: 'src/a.ts', start_line: 1, end_line: 120 });
      const args = callTool.mock.calls[0][1] as Record<string, unknown>;
      expect(args.context_length).toBe(16384);
      expect(args.session_id).toBe('s1');
      expect(args.index_snapshot_id).toBe('snap1');
    });

    it('does not override a model-supplied context_length', async () => {
      const callTool = vi.fn().mockResolvedValue('ok');
      const bridge = { callTool } as unknown as McpBridge;
      const handler = createExecuteHandler(bridge, 'read_code_block', blockSchema, {
        getEnginePin: () => ({ sessionId: 's1', indexSnapshotId: 'snap1' }) as never,
        contextLength: 16384,
      });
      await handler('id-cl2', { file_path: 'src/a.ts', start_line: 1, end_line: 120, context_length: 999999 });
      expect((callTool.mock.calls[0][1] as Record<string, unknown>).context_length).toBe(999999);
    });

    it('hides context_length from the model-visible schema', () => {
      const stripped = stripAutoPinnedSchemaFields(blockSchema);
      expect(stripped.properties).not.toHaveProperty('context_length');
    });
  });

  // The handler DENIAL tests (EC-1/EC-5/EC-6/EC-7/EC-8/EC-9 + Contract B
  // isError assertions) live in `mcp-bridge-extension.denials.test.ts`
  // (split out — the 200-line file gate).

  it('PBT-01: property — all option combos build a consistent registry (no throw, no network)', () => {
    const optionsArb = fc.record({
      allowDynamicChaining: fc.option(fc.boolean(), { nil: undefined }),
      withHook: fc.boolean(),
      withAudit: fc.boolean(),
    });
    fc.assert(
      fc.property(optionsArb, ({ allowDynamicChaining, withHook, withAudit }) => {
        const callTool = vi.fn();
        const bridge = { callTool } as unknown as McpBridge;
        const options: Record<string, unknown> = {
          allowDynamicChaining,
          ...(withHook ? { approvalHook: async () => true } : {}),
          ...(withAudit ? { auditLog: () => undefined } : {}),
        };
        let built: Array<{ name: string }> = [];
        expect(() => {
          built = buildMcpBridgeAgentTools(bridge, options as never) as Array<{ name: string }>;
        }).not.toThrow();
        const names = built.map((t) => t.name);
        for (const name of CONCRETE) expect(names).toContain(name);
        // Pair travels together: both present iff opt-in === true.
        for (const name of PAIR) expect(names.includes(name)).toBe(allowDynamicChaining === true);
        expect(built).toHaveLength(allowDynamicChaining === true ? 7 : 5);
        expect(new Set(names).size).toBe(names.length); // unique (BR-1)
        expect(callTool).not.toHaveBeenCalled(); // 0 network during build (N-6)
      }),
      { numRuns: 200 },
    );
  });
});
