/**
 * Unit tests for the MCP-bridge execute-handler DENIALS (split from
 * mcp-bridge-extension.agent-tools.test.ts — 200-line gate).
 *
 * SA4E-445 Contract B: every denial below must carry TOP-LEVEL `isError: true`
 * + the 3-part message (what / why / next step). The full invariant scan lives
 * in `denial-message-invariant.test.ts`.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { createExecuteHandler, buildMcpBridgeAgentTools } from '../mcp-bridge-extension';
import type { McpBridge } from '../../../mcp/mcp-bridge';
import { McpToolTimeoutError } from '../../../mcp/mcp-bridge';
import { McpServerNotRunningError } from '../../../types/server-types';
import { asTools } from './mcp-bridge-extension.helpers';

describe('MCP-bridge handler denials (SA4E-367 EC / SA4E-445 Contract B)', () => {
  let mockBridge: McpBridge;

  beforeEach(() => {
    mockBridge = { callTool: vi.fn() } as any;
  });

  it('find_tools executes via bridge.callTool; missing query fails validation (EC-8)', async () => {
    const audit = vi.fn();
    (mockBridge.callTool as any).mockResolvedValue({ tools: [] });
    const tools = asTools(buildMcpBridgeAgentTools(mockBridge, { allowDynamicChaining: true, auditLog: audit }));
    const findTools = tools.find((t) => t.name === 'find_tools')!;
    const result = await findTools.execute('id-f1', { query: 'draw diagram', top_k: 5 });
    expect(mockBridge.callTool).toHaveBeenCalledTimes(1);
    expect(mockBridge.callTool).toHaveBeenCalledWith('find_tools', { query: 'draw diagram', top_k: 5 });
    expect(result.details).toMatchObject({ success: true, toolName: 'find_tools' });
    expect(audit.mock.calls[0][0]).toEqual({
      toolName: 'find_tools', argKeys: ['query', 'top_k'], decision: 'auto-approved',
    });
    expect(JSON.stringify(audit.mock.calls[0][0])).not.toContain('draw diagram');
    // EC-8: missing required query → validation text, no bridge call, no audit.
    (mockBridge.callTool as any).mockClear();
    audit.mockClear();
    const invalid = await findTools.execute('id-f2', {});
    expect(invalid.content[0].text).toMatch(/^Validation failed: /);
    expect(invalid.details).toMatchObject({ error: 'validation', toolName: 'find_tools' });
    expect(mockBridge.callTool).not.toHaveBeenCalled();
    expect(audit).not.toHaveBeenCalled();
  });

  it('find_tools handler without opt-in → chaining_denied (pair defense-in-depth, EC-1)', async () => {
    const audit = vi.fn();
    const handler = createExecuteHandler(
      mockBridge, 'find_tools', { required: ['query'] }, { auditLog: audit },
    );
    const result = await handler('id-f3', { query: 'x' });
    // SA4E-445 Contract B: 3-part denial (what/why/next) + TOP-LEVEL isError.
    expect(result.content[0].text).toContain('Dynamic tool chaining is disabled');
    expect(result.content[0].text).toContain('explicit opt-in');
    expect(result.content[0].text).toContain('Next:');
    expect((result as { isError?: boolean }).isError).toBe(true);
    expect(result.details).toMatchObject({ error: 'chaining_denied', toolName: 'find_tools' });
    expect(mockBridge.callTool).not.toHaveBeenCalled();
  });

  // SECURITY-REVIEW condition 2 (L-3/EC-9): names NOT in TOOL_ALLOWLIST are
  // DENIED as chained targets — locks the fail-closed default.
  // (`get_curated_context` IS allowlisted since SA4E-420, so it is no longer
  // a denied target — it is a first-class bridge tool.)
  it('EC-9: opted-in dynamic call with non-allowlisted targets → chaining_denied (fail-closed)', async () => {
    const audit = vi.fn();
    const handler = createExecuteHandler(
      mockBridge, 'execute_dynamic_tool', { required: ['tool_name'] },
      { allowDynamicChaining: true, auditLog: audit },
    );
    for (const target of ['stream_write_file', 'drawio_export_png', 'orchestration_status', 'embed_image']) {
      const denied = await handler('id-ec9', { tool_name: target, arguments: {} });
      // SA4E-445 Contract B: 3-part denial + TOP-LEVEL isError (no silent denial).
      expect(denied.content[0].text).toMatch(new RegExp(`^Dynamic tool chaining denied: '${target}' is not allowlisted`));
      expect((denied as { isError?: boolean }).isError).toBe(true);
      // SA4E-445: the refusal names the exact allowed targets so the model self-corrects.
      expect(denied.content[0].text).toContain('Allowed targets (exact names): jira_get_issue, mem_search');
      expect(denied.details).toMatchObject({
        error: 'chaining_denied', toolName: 'execute_dynamic_tool', target,
      });
    }
    expect(mockBridge.callTool).not.toHaveBeenCalled();
    expect(audit.mock.calls.every((c) => c[0].decision === 'denied')).toBe(true);
    // SA4E-445: an allowlisted MUTATING target (mem_ingest) also fails closed
    // without an approval hook — the approval denial is the accurate message
    // (the target IS allowlisted; consent could not be granted).
    const mutating = await handler('id-ec9-ok', { tool_name: 'mem_ingest', arguments: { content: 'x' } });
    expect((mutating as { isError?: boolean }).isError).toBe(true);
    expect(mutating.details).toMatchObject({ error: 'approval_denied', toolName: 'mem_ingest' });
    expect(mockBridge.callTool).not.toHaveBeenCalled();
  });

  it('opted-in execute_dynamic_tool routes the MUTATING target through the hook (denial blocks, audited)', async () => {
    const audit = vi.fn();
    const tools = asTools(buildMcpBridgeAgentTools(mockBridge, {
      allowDynamicChaining: true, approvalHook: async () => false, auditLog: audit,
    }));
    const dyn = tools.find((t) => t.name === 'execute_dynamic_tool')!;
    // SA4E-445: read-only targets (code_search) no longer prompt — the hook
    // sees the CONCRETE mutating target, so the denial names it (not the wrapper).
    const result = await dyn.execute('id-a1', { tool_name: 'mem_ingest', arguments: { content: 'x' } });
    // SA4E-445 Contract B: was a SILENT denial — now 3-part message + TOP-LEVEL isError.
    expect(result.content[0].text).toContain("Tool call denied by approval: 'mem_ingest'");
    expect(result.content[0].text).toContain('Next:');
    expect((result as { isError?: boolean }).isError).toBe(true);
    expect(result.details?.error).toBe('approval_denied');
    expect(mockBridge.callTool).not.toHaveBeenCalled();
  });

  it('McpServerNotRunningError → exact fail-safe error text, no throw (EC-5)', async () => {
    (mockBridge.callTool as any).mockRejectedValue(new McpServerNotRunningError());
    const tools = asTools(buildMcpBridgeAgentTools(mockBridge));
    const memSearch = tools.find((t) => t.name === 'mem_search')!;
    const result = await memSearch.execute('id-2', { query: 'personalized rules' });
    // SA4E-445 Contract B: legacy prefix kept (tool name quoted) + 3-part + TOP-LEVEL isError.
    expect(result.content[0].text).toContain("Error invoking 'mem_search': MCP Server is not running.");
    expect(result.content[0].text).toContain('Next:');
    expect((result as { isError?: boolean }).isError).toBe(true);
    expect(result.details).toMatchObject({ error: 'mcp_error', toolName: 'mem_search' });
  });

  it('timeout and generic bridge errors → error text without throwing (EC-6/EC-7)', async () => {
    const tools = asTools(buildMcpBridgeAgentTools(mockBridge));
    const memSearch = tools.find((t) => t.name === 'mem_search')!;
    (mockBridge.callTool as any).mockRejectedValueOnce(new McpToolTimeoutError('mem_search', 60000));
    const timedOut = await memSearch.execute('id-7', { query: 'q' });
    expect(timedOut.content[0].text).toContain("Error invoking 'mem_search':");
    expect(timedOut.content[0].text).toContain('timed out after 60000ms');
    expect(timedOut.details?.error).toBe('mcp_error');
    (mockBridge.callTool as any).mockRejectedValueOnce(new Error('HTTP 500 from MCP server'));
    const generic = await memSearch.execute('id-8', { query: 'q' });
    // SA4E-445 Contract B: legacy prefix kept (tool name quoted) + TOP-LEVEL isError (was silent).
    expect(generic.content[0].text).toContain("Error invoking 'mem_search': HTTP 500 from MCP server");
    expect((generic as { isError?: boolean }).isError).toBe(true);
    expect(generic.details?.error).toBe('mcp_error');
  });
});
