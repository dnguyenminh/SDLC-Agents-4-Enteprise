/**
 * SA4E-454 — the tool RESOLVERS of the session loadout.
 *
 * Split out of `loadout.ts` so that file stays inside the repo standard
 * (≤200 lines/file). The behaviour is UNCHANGED — only the file boundary moved.
 */
import type { AgentTool } from '@earendil-works/pi-agent-core';
import { McpBridge } from '../../mcp/mcp-bridge';
import { buildMcpBridgeAgentTools, buildMcpBridgeAgentToolsLive } from '../../pi-agent/extensions/mcp-bridge-extension';
import { createBridgeToolApprovalHook } from './bridge-tool-approval.js';
import { debugLog } from '../../debug-logger';
import { getPiExtensionAgentTools } from '../pi-extension-runtime.js';
import type { EngineSessionPin, SessionHostOptions } from './types.js';

/** The raw shell tools (hidden when the engine pin is active). */
const RAW_SHELL_TOOLS = new Set(['bash', 'powershell']);

/** The names of the extension tools (empty when they are skipped). */
export async function resolveExtensionToolNames(
  workspaceRoot: string,
  hasEngineRun: boolean,
  skipExtensionTools: boolean,
): Promise<string[]> {
  if (skipExtensionTools) return [];
  try {
    const ext = await getPiExtensionAgentTools(workspaceRoot);
    if (ext.loaded.length > 0 || ext.skipped.length > 0) {
      debugLog(`[PiSessionHost] extensions: loaded=${ext.loaded.length} skipped=${ext.skipped.length}`);
    }
    return ext.tools.map((t) => t.name).filter((n) => !hasEngineRun || !RAW_SHELL_TOOLS.has(n));
  } catch (err) {
    debugLog(`[PiSessionHost] extension names skipped: ${(err as Error).message}`);
    return [];
  }
}

/** The MCP bridge tools of the session (live first, static fallback). */
export async function resolveBridgeTools(
  opts: SessionHostOptions,
  getEnginePin?: () => EngineSessionPin | undefined,
  contextLength?: number,
): Promise<AgentTool[]> {
  if (!(opts.mcpBridge instanceof McpBridge)) {
    debugLog('[PiSessionHost] mcp bridge absent — bridge tools omitted (degraded)');
    return [];
  }
  const bridge = opts.mcpBridge;
  // SA4E-445: contextLength lets read_code_block scale its window to the model.
  // SA4E-445: mutating / non-allowlisted chained targets ask the user in chat
  // (the in-chat Allow/Deny card); fail-closed when no chat panel is listening.
  const bridgeOpts = {
    allowDynamicChaining: true, getEnginePin, contextLength,
    approvalHook: createBridgeToolApprovalHook({ tabId: opts.tabId, workspaceRoot: opts.workspaceRoot }),
  };
  let tools = await buildMcpBridgeAgentToolsLive(bridge, bridgeOpts);
  for (let attempt = 0; attempt < 3 && tools.length === 0 && bridge.isAvailable(); attempt++) {
    await new Promise((r) => setTimeout(r, 400));
    tools = await buildMcpBridgeAgentToolsLive(bridge, bridgeOpts);
  }
  if (tools.length > 0) {
    // Merge any missing core bridge definitions (e.g. execute_dynamic_tool, find_tools, mem_search)
    // when the live wrapper returns only a partial subset (such as wrapper-local design-gate tools).
    const liveNames = new Set(tools.map((t) => t.name));
    const missing = buildMcpBridgeAgentTools(bridge, bridgeOpts).filter((t) => !liveNames.has(t.name));
    debugLog(`[PiSessionHost] mcp live tools: ${tools.length} from tools/list (+${missing.length} core fallback)`);
    return missing.length > 0 ? [...tools, ...missing] : tools;
  }
  const fallback = buildMcpBridgeAgentTools(bridge, bridgeOpts);
  debugLog(`[PiSessionHost] mcp live tools unavailable — static fallback: ${fallback.length}`);
  return fallback;
}
