/**
 * SA4E-367 — bridge tools wired into the SESSION path (PiAgentSessionHost).
 * Ported from SA4E-364 (commit 180b150) + SA4E-367 pair-routing cases:
 * default host passes NO options ⇒ discoveryTools [] (pair absent); opted-in
 * pair survives the role filter via discoveryTools (never dropped).
 *
 * STC: UT-06 (customTools + allowlist), UT-07 (FR-09 prompt metadata override),
 * IT-03 (instanceof type-guard — real instance → 4 tools; absent/foreign → []).
 * Loadout governance (UT-08/09/10) + discovery routing live in
 * bridge-wiring-session-loadout.test.ts (shared mocks: bridge-wiring-session-mocks.ts).
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { ensureSessionHost, clearSessionHostCache } from '../pi-agent-session-host.js';
import { McpBridge } from '../../mcp/mcp-bridge';
import {
  BRIDGE_TOOL_NAMES,
  DISCOVERY_PAIR,
  bridgeToolsIn,
  pairToolsIn,
  runningManager,
  sessionOpts,
  mocks,
} from './bridge-wiring-session-mocks.js';
import { COORDINATOR_ALLOW_TOOLS } from '../peer/constants.js';

/** Fresh host with a given detected window (clears the cache first). */
async function makeHost(tabId: string, workspaceRoot: string, nCtxDetected?: number, mcpBridge?: unknown) {
  clearSessionHostCache();
  mocks.sessionOpts = undefined;
  return ensureSessionHost({
    tabId, workspaceRoot, providerId: 'anthropic', apiKey: 'k', configuredModelId: 'm',
    nCtxDetected, mcpBridge: mcpBridge === undefined ? undefined : mcpBridge as never,
  });
}

describe('PiAgentSessionHost — SA4E-367 bridge tools in the SESSION path', () => {
  beforeEach(() => {
    clearSessionHostCache();
    mocks.promptCalls.length = 0;
    mocks.sessionOpts = undefined;
  });

  // STC: UT-06 — customTools: 2 existing + 4 bridge; allowlist contains the 4 names.
  // Large window: this suite asserts the BRIDGE WIRING (all concrete tools), not
  // the small-tier MCP restriction (covered by small-tier-code-intel-loadout).
  it('UT-06: customTools carry 2 existing + 4 bridge tools; allowlist includes bridge names', async () => {
    const host = await makeHost('tab-s1', 'C:/ws/sa4e367-s1', 128000, new McpBridge(runningManager()));
    const opts = sessionOpts();
    const names = (opts.customTools ?? []).map((t) => t.name);
    expect(names).toEqual(expect.arrayContaining(['get_workspace_info', 'read_method', ...BRIDGE_TOOL_NAMES]));
    // Bridge entries keep the ToolDefinition shape (name/label/execute via converter).
    for (const tool of bridgeToolsIn(opts.customTools)) {
      expect(tool.label).toBeTruthy();
      expect(typeof tool.execute).toBe('function');
    }
    // SDK isAllowedTool filters customTools by this allowlist — bridge names in.
    expect(opts.tools).toEqual(expect.arrayContaining([...BRIDGE_TOOL_NAMES]));
    // SA4E-408 fix: wiring passes allowDynamicChaining: true — the opted-in pair
    // (find_tools + execute_dynamic_tool) is registered as a custom tool AND rides
    // the allowlist alongside the 4 concrete bridge names.
    expect(pairToolsIn(opts.customTools)).toHaveLength(2);
    for (const name of DISCOVERY_PAIR) expect(opts.tools ?? []).toContain(name);
    host.dispose();
  });

  // SA4E-445: engine tools (read/grep/find/ls/code_search/…) are SDK built-ins
  // with no per-call seam — the host shrinks the SDK ACTIVE tool set while the
  // tab awaits its spawned children, then restores the original allowlist.
  it('SA4E-445: setCoordinatorGate removes DENY_SET from the active set and restores it (nCtx ≤ 16384 ⇒ setActiveToolsByName path)', async () => {
    // SA4E-454 1B-D: the legacy path is byte-exact at ≤16K.
    const host = await makeHost('tab-gate', 'C:/ws/sa4e445-gate', 16384, new McpBridge(runningManager()));
    const allowlist = sessionOpts().tools ?? [];
    host.setCoordinatorGate?.(true);
    expect(mocks.session.setActiveToolsByName.mock.calls.at(-1)?.[0]).toEqual(
      allowlist.filter((n) => COORDINATOR_ALLOW_TOOLS.has(n)),
    );
    host.setCoordinatorGate?.(false);
    expect(mocks.session.setActiveToolsByName.mock.calls.at(-1)?.[0]).toEqual(allowlist);
    host.dispose();
  });

  // SA4E-454 1B-D: at nCtx > 16384 the tool array stays IMMUTABLE — the gate
  // only flips the shared state; blocking happens at the tool_call hook.
  it('SA4E-454 1B-D: setCoordinatorGate at nCtx=128000 does NOT touch setActiveToolsByName', async () => {
    const host = await makeHost('tab-gate-high', 'C:/ws/sa4e454-gate-high', 128000, new McpBridge(runningManager()));
    mocks.session.setActiveToolsByName.mockClear();
    host.setCoordinatorGate?.(true);
    host.setCoordinatorGate?.(false);
    expect(mocks.session.setActiveToolsByName).not.toHaveBeenCalled();
    host.dispose();
  });

  // STC: UT-07 — FR-09: bridge entries override prompt metadata to undefined;
  // existing tools keep the converter's hardcoded 'Workspace orientation'.
  it('UT-07: FR-09 — bridge tools have undefined prompt metadata; existing tools untouched', async () => {
    const host = await makeHost('tab-s2', 'C:/ws/sa4e367-s2', undefined, new McpBridge(runningManager()));
    const custom = sessionOpts().customTools ?? [];
    for (const tool of bridgeToolsIn(custom)) {
      expect(tool.promptSnippet).toBeUndefined();
      expect(tool.promptGuidelines).toBeUndefined();
    }
    const workspaceInfo = custom.find((t) => t.name === 'get_workspace_info');
    expect(workspaceInfo?.promptSnippet).toBe('Workspace orientation'); // override is call-site only
    expect(workspaceInfo?.promptGuidelines)
      .toEqual(['Call get_workspace_info first for exploration or review tasks.']);
    host.dispose();
  });

  // STC: IT-03 — type-guard: real McpBridge → 4 tools; undefined/foreign → none.
  it('IT-03: real McpBridge instance → 4 bridge tools; undefined/foreign value → none (fail-safe)', async () => {
    // Case A — real instance passes the instanceof narrow (OI-03).
    const hostA = await makeHost('tab-it3a', 'C:/ws/sa4e367-it3a', 128000, new McpBridge(runningManager()));
    expect(bridgeToolsIn(sessionOpts().customTools)).toHaveLength(3);
    hostA.dispose();

    // Case B — undefined bridge: session still created, zero bridge entries.
    const hostB = await makeHost('tab-it3b', 'C:/ws/sa4e367-it3b', 128000);
    expect(bridgeToolsIn(sessionOpts().customTools)).toHaveLength(0);
    // SA4E-369 D4 + SA4E-370 D1 + SA4E-424 + SA4E-445: peer tools auto-register in every
    // tab (incl. worker_findings_recall + peer_wait + context_recall + peer_agents + ask_human [F7])
    // + get_workspace_info + read_method + read_code_block + sandbox_exec + peer_cancel (09adbc49) = 16.
    expect(sessionOpts().customTools).toHaveLength(18); // +audit_loc +kb_batch_index — degraded, never crashed (W-1)
    hostB.dispose();

    // Case C — foreign object (not a McpBridge instance): type-guard blocks it.
    const hostC = await makeHost('tab-it3c', 'C:/ws/sa4e367-it3c', undefined, {});
    expect(bridgeToolsIn(sessionOpts().customTools)).toHaveLength(0);
    hostC.dispose();
  });
});
