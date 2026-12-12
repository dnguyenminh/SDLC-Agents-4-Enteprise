/**
 * Unit tests for 16K small-tier Code-Intelligence and discovery tool loadout unlocking.
 */
import { describe, it, expect } from 'vitest';
import type { AgentTool } from '@earendil-works/pi-agent-core';
import type { ContextBudget } from '../../../pi-agent/models/ContextBudget';
import { toolSchemaTokenCap } from '../../../pi-agent/tool-loadout';
import { buildSessionLoadout } from '../loadout';
import {
  isSmallTierBridgeTool,
  SMALL_TIER_CODE_INTEL_TOOLS,
} from '../../../pi-agent/extensions/tool-definitions';

import { McpBridge } from '../../../mcp/mcp-bridge';

function createMockTool(name: string): AgentTool {
  return {
    name,
    label: name,
    description: `Mock tool ${name}`,
    parameters: { type: 'object', properties: {} },
    execute: async () => ({ content: [{ type: 'text', text: 'ok' }] }),
  } as unknown as AgentTool;
}

describe('isSmallTierBridgeTool — tool classification', () => {
  it('identifies core engine tools, discovery tools, and code intel tools as small tier', () => {
    for (const name of SMALL_TIER_CODE_INTEL_TOOLS) {
      expect(isSmallTierBridgeTool(name)).toBe(true);
    }
    expect(isSmallTierBridgeTool('find_tools')).toBe(true);
    expect(isSmallTierBridgeTool('execute_dynamic_tool')).toBe(true);
    expect(isSmallTierBridgeTool('jira_get_issue')).toBe(false);
    expect(isSmallTierBridgeTool('unknown_tool')).toBe(false);
  });
});

describe('buildSessionLoadout — 16K small tier unlocking', () => {
  const budget16k: ContextBudget = {
    nCtx: 16384,
    reserveOutput: 2000,
    safetyMargin: 1311,
    staticBudget: 9151,
    historyBudget: 3922,
  };

  const sampleToolNames = [
    'search_symbols',
    'get_file_skeleton',
    'read_code_block',
    'query_call_graph',
    'get_repo_map',
    'find_tools',
    'execute_dynamic_tool',
    'mem_search',
    'get_curated_context',
    'code_search',
    'jira_get_issue',
    'drawio_export_png',
  ];

  it('preserves discovery tools and code-intel tools on 16K small tier with engine pin', async () => {
    const mockBridgeTools = sampleToolNames.map(createMockTool);
    const mockManager = { status: 'running', invokeTool: async () => '' } as any;
    const bridge = new McpBridge(mockManager);
    bridge.isAvailable = () => true;
    bridge.listTools = async () => mockBridgeTools.map((t) => ({ name: t.name, description: t.description }));

    const result = await buildSessionLoadout(
      budget16k,
      {
        workspaceRoot: 'C:/test/workspace',
        role: 'DEV',
        phase: 'implementation',
        mcpBridge: bridge,
      },
      () => ({ sessionId: 'sess-1', indexSnapshotId: 'snap-1' }),
    );

    const bridgeNames = result.bridgeTools.map((t) => t.name);
    expect(bridgeNames).toContain('find_tools');
    expect(bridgeNames).toContain('execute_dynamic_tool');
    expect(bridgeNames).toContain('mem_search');
    expect(bridgeNames).toContain('get_curated_context');
    expect(bridgeNames).toContain('code_search');
    expect(bridgeNames).not.toContain('jira_get_issue');

    const allowlist = result.loadout.loadout;
    expect(allowlist).toContain('find_tools');
    expect(allowlist).toContain('execute_dynamic_tool');
    expect(allowlist).toContain('mem_search');
    expect(allowlist).toContain('get_curated_context');
    expect(allowlist).toContain('code_search');

    const cap = toolSchemaTokenCap(budget16k);
    expect(result.loadout.schemaTokens).toBeLessThanOrEqual(cap);
    expect(result.loadout.capExceeded).toBe(false);
  });

  it('allows get_curated_context and mem_search for BA role on 16K small tier', async () => {
    const mockBridgeTools = sampleToolNames.map(createMockTool);
    const mockManager = { status: 'running', invokeTool: async () => '' } as any;
    const bridge = new McpBridge(mockManager);
    bridge.isAvailable = () => true;
    bridge.listTools = async () => mockBridgeTools.map((t) => ({ name: t.name, description: t.description }));

    const result = await buildSessionLoadout(
      budget16k,
      { workspaceRoot: 'C:/test/workspace', role: 'BA', phase: 'specification', mcpBridge: bridge },
      () => ({ sessionId: 'sess-1', indexSnapshotId: 'snap-1' }),
    );

    const allowlist = result.loadout.loadout;
    expect(allowlist).toContain('find_tools');
    expect(allowlist).toContain('execute_dynamic_tool');
    expect(allowlist).toContain('mem_search');
    expect(allowlist).toContain('get_curated_context');
    // SA4E-445 v2.7: every reviewer role can locate code (BA reviews need it too).
    expect(allowlist).toContain('code_search');
  });
});
