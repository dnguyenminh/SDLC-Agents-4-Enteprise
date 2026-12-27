/**
 * SA4E-459 — `mem_generate` (backend generation / CRAG) wired into the
 * extension as a read-only, bridge-discoverable tool. A single oversized
 * result is capped by `toolOutputCapPatch` so a 16K model window is never blown.
 */
import { describe, it, expect, vi } from 'vitest';
vi.mock('vscode', () => ({}));
import {
  TOOL_ACCESS_REGISTRY, isReadOnlyTool, isAllowedInReadOnlyMode,
  readOnlyGateVerdict, KNOWN_MUTATING_TOOLS,
} from '../tool-capability-registry.js';
import { filterToolsForAccessMode, coordinatorGateToolCallOutcome, createCoordinatorGateState } from '../coordinator-tool-gate.js';
import { TOOLS, TOOL_ALLOWLIST, isAllowedBridgeTool } from '../../../pi-agent/extensions/tool-definitions.js';
import { buildMcpBridgeAgentTools, buildMcpBridgeAgentToolsLive } from '../../../pi-agent/extensions/mcp-bridge-extension.js';
import { toolOutputCapChars, toolOutputCapPatch } from '../tool-output-cap.js';
import { createToolFeedbackExtension } from '../tool-feedback-extension.js';

const generateEvent = (text: string) => ({
  toolName: 'mem_generate', toolCallId: 'g1', isError: false, input: { query: 'TTL?' },
  content: [{ type: 'text', text }],
});

describe('mem_generate — read-only capability declaration', () => {
  it('is declared read-only and allowed on read-only turns', () => {
    expect(TOOL_ACCESS_REGISTRY['mem_generate']).toBe('read-only');
    expect(isReadOnlyTool('mem_generate')).toBe(true);
    expect(isAllowedInReadOnlyMode('mem_generate')).toBe(true);
    expect(readOnlyGateVerdict('mem_generate')).toBeUndefined();
    expect(KNOWN_MUTATING_TOOLS.has('mem_generate')).toBe(false);
  });

  it('passes the read-only allowlist filter and coordinator gate', () => {
    expect(filterToolsForAccessMode(['mem_generate', 'write'], 'read-only')).toEqual(['mem_generate']);
    const state = createCoordinatorGateState(['mem_generate', 'write']);
    expect(coordinatorGateToolCallOutcome({ ...state, readOnly: true }, 'mem_generate')).toBeUndefined();
  });
});

describe('mem_generate — discoverable / callable through the existing MCP bridge', () => {
  it('is in the concrete bridge allowlist and static TOOLS catalog', () => {
    expect(isAllowedBridgeTool('mem_generate')).toBe(true);
    expect(TOOL_ALLOWLIST.has('mem_generate')).toBe(true);
    const def = TOOLS.find((t) => t.name === 'mem_generate');
    expect(def).toBeDefined();
    expect((def!.parameters as { required: string[] }).required).toContain('query');
  });

  it('static builder exposes mem_generate with a working execute handler', async () => {
    const bridge = { callTool: vi.fn().mockResolvedValue({ content: [{ type: 'text', text: '{"success":true}' }] }) } as never;
    const tools = buildMcpBridgeAgentTools(bridge, { allowDynamicChaining: true });
    const gen = tools.find((t) => t.name === 'mem_generate');
    expect(gen).toBeDefined();
    await gen!.execute('call-1', { query: 'What is the cache TTL?' }, undefined as never);
    expect((bridge.callTool as unknown as ReturnType<typeof vi.fn>).mock.calls[0][0]).toBe('mem_generate');
  });

  it('live tools/list builder maps the backend tool dynamically (no hardcoded prefix/URL)', async () => {
    const bridge = {
      listTools: vi.fn().mockResolvedValue([{ name: 'mem_generate', description: 'RAG answer', inputSchema: { type: 'object', properties: { query: { type: 'string' } } } }]),
      callTool: vi.fn().mockResolvedValue({ content: [{ type: 'text', text: 'ok' }] }),
    } as never;
    const tools = await buildMcpBridgeAgentToolsLive(bridge);
    expect(tools.map((t) => t.name)).toContain('mem_generate');
  });
});

describe('mem_generate — tier budget / output cap on a 16K window', () => {
  it('toolOutputCapPatch caps an oversized mem_generate result to the tier budget', () => {
    const huge = 'HEAD: {"success":true,' + 'x'.repeat(50_000) + '"answer":"tail summary"}';
    const cap = toolOutputCapChars(4_000); // 16K model safe threshold ~4K tokens
    const patch = toolOutputCapPatch(generateEvent(huge), undefined, 4_000);
    expect(patch).toBeDefined();
    const text = patch!.content[0].text;
    expect(text.length).toBeLessThan(cap + 400);
    expect(text).toContain('[truncated:');
    expect(text.startsWith('HEAD:')).toBe(true);
    expect(text.endsWith('"answer":"tail summary"}')).toBe(true);
  });

  it('feedback extension applies the same cap to a mem_generate tool_result event', () => {
    const handlers = new Map<string, (e: unknown) => unknown>();
    const ext = createToolFeedbackExtension({ workspaceRoot: process.cwd(), safeThresholdTokens: 4_000 } as never) as { factory: (pi: unknown) => void };
    ext.factory({ on: (ev: string, h: (e: unknown) => unknown) => handlers.set(ev, h) });
    const patch = handlers.get('tool_result')!(generateEvent('x'.repeat(20_000))) as { content: Array<{ text: string }> };
    expect(patch.content[0].text.length).toBeLessThan(toolOutputCapChars(4_000) + 400);
  });
});
