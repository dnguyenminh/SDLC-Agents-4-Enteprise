/**
 * SA4E-445 — chained-target approval policy for `execute_dynamic_tool`.
 *
 * The hard allowlist refusal is REPLACED by the in-chat approval flow:
 * read-only allowlisted targets run without prompting; non-allowlisted /
 * mutating / newly-added targets route through approvalHook (approve → run,
 * deny → fail closed, no hook → fail closed); malformed targets are still
 * rejected immediately. Discovery (find_tools) stays open for ANY tool.
 */
import { describe, it, expect, vi } from 'vitest';
import { createExecuteHandler, bridgeRequiresApproval } from '../mcp-bridge-extension';
import {
  BRIDGE_APPROVAL_TOOLS, chainedTargetNeedsApproval, isMalformedToolTarget,
} from '../bridge-target-policy';
import type { McpBridge } from '../../../mcp/mcp-bridge';

/** A bridge whose callTool resolves `{ ok: true }` and records every call. */
function mockBridge() {
  const bridge = { callTool: vi.fn().mockResolvedValue({ ok: true }) } as unknown as McpBridge;
  return bridge;
}

/** No `required` — a missing toolName must reach the chained-target check. */
const NO_SCHEMA = { type: 'object' };

function dynHandler(bridge: McpBridge, options?: Parameters<typeof createExecuteHandler>[3]) {
  return createExecuteHandler(bridge, 'execute_dynamic_tool', NO_SCHEMA, {
    allowDynamicChaining: true, ...options,
  });
}

describe('chained-target policy (pure)', () => {
  it('read-only allowlisted targets need no approval', () => {
    for (const t of ['code_search', 'mem_search', 'mem_generate', 'get_curated_context', 'get_module_context', 'read_code_block']) {
      expect(chainedTargetNeedsApproval(t), t).toBe(false);
    }
  });

  it('non-allowlisted + mutating + allowlisted-mutating targets need approval', () => {
    for (const t of ['mem_ingest_file', 'mem_ingest_files', 'future_custom_tool', 'mem_ingest']) {
      expect(chainedTargetNeedsApproval(t), t).toBe(true);
    }
  });

  it('malformed targets: missing / non-string / empty / prefixed / spaced', () => {
    expect(isMalformedToolTarget(undefined)).toBe(true);
    expect(isMalformedToolTarget(42)).toBe(true);
    expect(isMalformedToolTarget('')).toBe(true);
    expect(isMalformedToolTarget('   ')).toBe(true);
    expect(isMalformedToolTarget('has space')).toBe(true);
    expect(isMalformedToolTarget('mcp__server__tool')).toBe(true); // transport prefix
    expect(isMalformedToolTarget('-dash')).toBe(true);
    expect(isMalformedToolTarget('1leading')).toBe(true);
    expect(isMalformedToolTarget('mem_ingest_file')).toBe(false);
    expect(isMalformedToolTarget('future_custom_tool')).toBe(false);
  });

  it('bridgeRequiresApproval stays aligned for the mem_ingest family', () => {
    expect(BRIDGE_APPROVAL_TOOLS.has('mem_ingest')).toBe(true);
    expect(BRIDGE_APPROVAL_TOOLS.has('mem_ingest_file')).toBe(true);
    expect(BRIDGE_APPROVAL_TOOLS.has('mem_ingest_files')).toBe(true);
    for (const t of ['mem_ingest', 'mem_ingest_file', 'mem_ingest_files']) {
      expect(bridgeRequiresApproval(t), t).toBe(true);
    }
    expect(bridgeRequiresApproval('code_search')).toBe(false);
  });
});

describe('execute_dynamic_tool — read-only target runs WITHOUT prompting', () => {
  it('allowlisted read-only chained target executes; the hook is never called', async () => {
    const bridge = mockBridge();
    const hook = vi.fn().mockResolvedValue(true);
    const res = await dynHandler(bridge, { approvalHook: hook })('id-1', {
      tool_name: 'code_search', arguments: { query: 'x' },
    });
    expect(hook).not.toHaveBeenCalled();
    expect(bridge.callTool).toHaveBeenCalledTimes(1);
    expect(res.details?.success).toBe(true);
  });
});

describe('execute_dynamic_tool — non-allowlisted target routes through the hook', () => {
  for (const target of ['mem_ingest_file', 'future_custom_tool']) {
    it(`${target}: user approves → the hook sees the concrete name + args, then runs`, async () => {
      const bridge = mockBridge();
      const hook = vi.fn().mockResolvedValue(true);
      const args = target === 'mem_ingest_file' ? { file_path: 'documents/x/BRD.md' } : { q: 1 };
      const res = await dynHandler(bridge, { approvalHook: hook })('id-2', {
        tool_name: target, arguments: args,
      });
      expect(hook).toHaveBeenCalledWith(target, args);
      expect(bridge.callTool).toHaveBeenCalledTimes(1);
      expect(res.details?.success).toBe(true);
    });

    it(`${target}: user denies → fail closed (approvalDenied, isError, no bridge call)`, async () => {
      const bridge = mockBridge();
      const hook = vi.fn().mockResolvedValue(false);
      const res = await dynHandler(bridge, { approvalHook: hook })('id-3', {
        tool_name: target, arguments: {},
      });
      expect((res as { isError?: boolean }).isError).toBe(true);
      expect(res.details?.error).toBe('approval_denied');
      expect(res.content[0].text).toContain(`'${target}'`);
      expect(bridge.callTool).not.toHaveBeenCalled();
    });

    it(`${target}: no approvalHook (headless) → fail closed (chaining_denied)`, async () => {
      const bridge = mockBridge();
      const res = await dynHandler(bridge)('id-4', { tool_name: target, arguments: {} });
      expect((res as { isError?: boolean }).isError).toBe(true);
      expect(res.details?.error).toBe('chaining_denied');
      expect(res.content[0].text).toContain(target);
      expect(bridge.callTool).not.toHaveBeenCalled();
    });
  }

  it('allowlisted MUTATING target (mem_ingest) also routes through the hook', async () => {
    const bridge = mockBridge();
    const hook = vi.fn().mockResolvedValue(true);
    const res = await dynHandler(bridge, { approvalHook: hook })('id-5', {
      tool_name: 'mem_ingest', arguments: { content: 'x' },
    });
    expect(hook).toHaveBeenCalledWith('mem_ingest', { content: 'x' });
    expect(bridge.callTool).toHaveBeenCalledTimes(1);
    expect(res.details?.success).toBe(true);
  });

  it('allowlisted MUTATING target without a hook fails closed with the APPROVAL denial', async () => {
    const bridge = mockBridge();
    const res = await dynHandler(bridge)('id-5b', { tool_name: 'mem_ingest', arguments: { content: 'x' } });
    expect((res as { isError?: boolean }).isError).toBe(true);
    // The target IS allowlisted — "consent could not be granted" is the accurate message.
    expect(res.details?.error).toBe('approval_denied');
    expect(bridge.callTool).not.toHaveBeenCalled();
  });
});

describe('execute_dynamic_tool — malformed / missing toolName rejected immediately', () => {
  it('missing, empty, non-string and prefixed names never reach the hook or the bridge', async () => {
    const bridge = mockBridge();
    const hook = vi.fn();
    const handler = dynHandler(bridge, { approvalHook: hook });
    for (const params of [{}, { tool_name: '' }, { tool_name: 'mcp__x__y' }, { toolName: 42 }]) {
      const res = await handler('id-6', params);
      expect((res as { isError?: boolean }).isError, JSON.stringify(params)).toBe(true);
      expect(res.details?.error).toBe('chaining_denied');
    }
    expect(hook).not.toHaveBeenCalled();
    expect(bridge.callTool).not.toHaveBeenCalled();
  });
});
