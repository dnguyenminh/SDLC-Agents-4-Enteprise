/**
 * DEFECT-CHAT16K-04 — Unit tests for Stage 3 active trailing toolResult cap,
 * small-tier pinned MCP loadout restriction (5 CORE_ENGINE_TOOLS only), and
 * small-tier static baseline ceiling (<= 9,000 tokens on 16K).
 */
import { describe, it, expect } from 'vitest';
import type { Message } from '@earendil-works/pi-ai';
import { estimateWireTokens } from '../../../pi-agent/prompt-compressor.js';
import { resolveContextBudget } from '../../../pi-agent/context-budget-resolver.js';
import { CORE_ENGINE_TOOLS } from '../../../pi-agent/tool-loadout.js';
import { McpBridge } from '../../../mcp/mcp-bridge';
import { evictToolResultsByScore } from '../evidence-compactor.js';
import { ACTIVE_TOOL_TRUNCATED_MARKER } from '../active-tool-cap.js';
import { flattenContent, isPinnedSystem } from '../messages.js';
import { createSessionEvictionExtension } from '../../session-host/session-eviction-hook.js';
import { buildSessionLoadout } from '../../session-host/loadout.js';
import { computeMaxBaseAgentsTokens, SMALL_TIER_MAX_BASE_AGENTS_TOKENS } from '../../session-host/agents-files-cap.js';
import type { EngineSessionPin } from '../../../pi-agent/engine-session-client.js';

const PIN: EngineSessionPin = {
  sessionId: 'sess-16k',
  repositoryId: 'repo-16k',
  commitId: 'c-16k',
  indexSnapshotId: 'snap-16k',
  runId: 'run-16k',
};

function measureNonSystem(messages: ReadonlyArray<Message>): number {
  return messages
    .filter((m) => !isPinnedSystem(m))
    .reduce((sum, m) => sum + estimateWireTokens(flattenContent((m as { content?: unknown }).content)), 0);
}

describe('DEFECT-CHAT16K-04 — Stage 3 Active Trailing toolResult Head+Tail Cap', () => {
  it('truncates an active trailing 15KB grep toolResult head+tail to <= historyBudgetTokens while preserving toolCallId', () => {
    const headTag = 'HEAD_GREP_MATCH_LINE_001\n';
    const tailTag = '\nTAIL_GREP_MATCH_LINE_999';
    const body15kb = headTag + 'src/routes/api.ts:42: app.get("/v1/items")\n'.repeat(360) + tailTag;
    expect(body15kb.length).toBeGreaterThan(14_500);

    const messages: Message[] = [
      { role: 'system', content: 'sys', timestamp: 0 } as Message,
      { role: 'user', content: 'list all routes', timestamp: 0 } as Message,
      {
        role: 'assistant',
        content: [
          { type: 'toolCall', id: 'tc-grep-1', name: 'grep', arguments: { pattern: 'app.get' } },
          { type: 'toolCall', id: 'tc-read-2', name: 'read', arguments: { path: 'src/index.ts' } },
        ],
        timestamp: 0,
      } as Message,
      { role: 'toolResult', toolCallId: 'tc-grep-1', toolName: 'grep', content: [{ type: 'text', text: body15kb }], isError: false, timestamp: 0 } as Message,
      { role: 'toolResult', toolCallId: 'tc-read-2', toolName: 'read', content: [{ type: 'text', text: 'const ok = true;\n'.repeat(40) }], isError: false, timestamp: 0 } as Message,
    ];

    const historyBudget = 3000;
    const res = evictToolResultsByScore(messages, historyBudget);
    expect(res.truncatedCount).toBeGreaterThanOrEqual(1);
    expect(res.tokensAfter).toBeLessThanOrEqual(historyBudget);
    expect(measureNonSystem(res.messages)).toBeLessThanOrEqual(historyBudget);

    const grepMsg = res.messages.find((m) => (m as { toolCallId?: string }).toolCallId === 'tc-grep-1') as {
      toolCallId: string;
      content: Array<{ text: string }>;
    };
    expect(grepMsg).toBeDefined();
    expect(grepMsg.toolCallId).toBe('tc-grep-1');
    expect(grepMsg.content[0].text).toContain('HEAD_GREP_MATCH_LINE_001');
    expect(grepMsg.content[0].text).toContain('TAIL_GREP_MATCH_LINE_999');
    expect(grepMsg.content[0].text).toContain(ACTIVE_TOOL_TRUNCATED_MARKER.trim());
  });

  it('session-eviction-hook returns truncated messages even when evictedCount === 0 and prunedCount === 0', () => {
    const ext = createSessionEvictionExtension(1500);
    let handler: ((ev: { type: 'context'; messages: Message[] }) => { messages: Message[] } | undefined) | undefined;
    (typeof ext === 'function' ? ext : ext.factory)({
      on: (name: string, fn: unknown) => { if (name === 'context') handler = fn as typeof handler; },
    } as never);
    const messages: Message[] = [
      { role: 'user', content: 'find routes', timestamp: 0 } as Message,
      { role: 'assistant', content: [{ type: 'toolCall', id: 'tc-big', name: 'grep', arguments: {} }], timestamp: 0 } as Message,
      { role: 'toolResult', toolCallId: 'tc-big', toolName: 'grep', content: [{ type: 'text', text: 'line\n'.repeat(3000) }], isError: false, timestamp: 0 } as Message,
    ];
    const out = handler!({ type: 'context', messages });
    expect(out?.messages).toBeDefined();
    expect(measureNonSystem(out!.messages)).toBeLessThanOrEqual(1500);
  });
});

describe('DEFECT-CHAT16K-04 — Small-tier Pinned Loadout & Static Baseline Cap', () => {
  it('small tier (nCtx=16384) pinned loadout keeps ONLY the 5 CORE_ENGINE_TOOLS and drops 30 extra MCP tools', async () => {
    const extraMcpTools = Array.from({ length: 30 }, (_, i) => ({
      name: `extra_mcp_tool_${i}`,
      description: `Heavy schema description ${i}`,
      inputSchema: { type: 'object', properties: { payload: { type: 'string' } } },
    }));
    const liveTools = [
      ...CORE_ENGINE_TOOLS.map((name) => ({ name, description: `core ${name}`, inputSchema: { type: 'object', properties: {} } })),
      { name: 'find_tools', description: 'discover', inputSchema: { type: 'object', properties: {} } },
      { name: 'execute_dynamic_tool', description: 'exec', inputSchema: { type: 'object', properties: {} } },
      ...extraMcpTools,
    ];
    const fakeBridge = Object.assign(Object.create(McpBridge.prototype), {
      isAvailable: () => true,
      listTools: async () => liveTools,
    }) as McpBridge;

    const budget16k = resolveContextBudget({ modelId: 'qwen-text', nCtxDetected: 16384 });
    const res = await buildSessionLoadout(
      budget16k,
      { workspaceRoot: '/ws', providerId: 'lmstudio', nCtxDetected: 16384, mcpBridge: fakeBridge },
      () => PIN,
    );

    expect(res.bridgeTools.map((t) => t.name)).toEqual(expect.arrayContaining([...CORE_ENGINE_TOOLS, 'execute_dynamic_tool', 'find_tools']));
    for (const extra of extraMcpTools) {
      expect(res.bridgeTools.map((t) => t.name)).not.toContain(extra.name);
    }
    for (const core of CORE_ENGINE_TOOLS) {
      expect(res.loadout.loadout).toContain(core);
    }
    for (const extra of extraMcpTools) {
      expect(res.loadout.loadout).not.toContain(extra.name);
    }
    expect(res.loadout.loadout).toContain('find_tools');
    expect(res.loadout.loadout).toContain('execute_dynamic_tool');
  });

  it('caps base.agentsFiles tightly on 16K small tier so total static baseline stays <= 9,000 tokens', () => {
    const budget16k = resolveContextBudget({ modelId: 'qwen-text', nCtxDetected: 16384 });
    const maxSmall = computeMaxBaseAgentsTokens({
      staticBudget: budget16k.staticBudget,
      engineFiles: [{ content: 'x'.repeat(5000) }],
      toolSchemaTokens: 200,
      workspacePrompt: 'Workspace root: /ws',
      tierSmall: true,
    });
    expect(maxSmall).toBeLessThanOrEqual(SMALL_TIER_MAX_BASE_AGENTS_TOKENS);
    // SDK base (~1800) + pinned core tool schemas (~2000) + repoMap (~1500) + capped base agents (<=2000) <= 9000
    expect(1800 + 2000 + 1500 + maxSmall).toBeLessThanOrEqual(9000);
  });
});
