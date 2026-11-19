/**
 * Tool loadout assembly for the PiAgentSessionHost (SA4E-336/355/360/364/367):
 * the OS-aware base allowlist, the role-aware loadout build, and the bare
 * name-token estimate used by the budget gate.
 */
import type { AgentTool } from '@earendil-works/pi-agent-core';
import { buildSessionToolLoadout, CORE_ENGINE_TOOLS, nameTools, toolSchemaTokenCap } from '../../pi-agent/tool-loadout.js';
import { SMALL_CONTEXT_WINDOW_THRESHOLD } from '../../pi-agent/model-router.js';
import { estimateToolSchemaTokens } from '../../pi-agent/tool-schema-tokens.js';
import type { ContextBudget } from '../../pi-agent/models/ContextBudget';
import { McpBridge } from '../../mcp/mcp-bridge';
import { buildMcpBridgeAgentTools, buildMcpBridgeAgentToolsLive } from '../../pi-agent/extensions/mcp-bridge-extension';
import { isCoreEngineTool, isDiscoveryTool } from '../../pi-agent/extensions/tool-definitions';
import { getPiExtensionAgentTools } from '../pi-extension-runtime.js';
import { WORKSPACE_INFO_TOOL_NAME } from '../workspace-info-tool.js';
import { SANDBOX_EXEC_TOOL_NAME } from './engine-safe-tools.js';
import { PEER_TOOL_NAMES } from '../peer/constants.js';
import { debugLog } from '../../debug-logger';
import type { EngineSessionPin, SessionHostOptions } from './types.js';

/**
 * SA4E-336: OS-aware base tool loadout (TDD §3.6).
 * win32 → include `powershell`, exclude `bash`; non-win32 → the reverse.
 * A single shell tool per platform avoids model confusion / dual shell.
 * SA4E-360 (C-360-R1): `read_method` joins the loadout as a core read-only
 * symbol-slice tool (delta ⑥).
 * @param _workspaceRoot workspace root (reserved; loadout is platform-driven)
 * @returns ordered tool-name allowlist including the orientation tool
 */
const RAW_SHELL_TOOLS = new Set(['bash', 'powershell']);

export function getSessionToolLoadout(
  _workspaceRoot: string,
  opts?: { engineSandboxActive?: boolean; enginePinned?: boolean },
): string[] {
  const shellTool = process.platform === 'win32' ? 'powershell' : 'bash';
  const enginePinned = Boolean(opts?.enginePinned || opts?.engineSandboxActive);
  // SA4E-424: when enginePin is active, omit raw unsandboxed powershell/bash
  // so the model cannot bypass sandbox_exec. Legacy/offline callers keep shellTool.
  const shellTools = opts?.engineSandboxActive ? [SANDBOX_EXEC_TOOL_NAME] : [shellTool, SANDBOX_EXEC_TOOL_NAME];
  // SA4E-411 DEFECT-LIVE-01: when enginePin is active, the 5 CORE_ENGINE_TOOLS are
  // non-negotiable minimum tools (never stripped by min-loadout) and legacy read_method
  // is omitted to save tool-schema tokens. Unpinned behavior is unchanged.
  const codeIntelTools = enginePinned ? [...CORE_ENGINE_TOOLS] : ['read_method'];
  return [
    'read', 'write', 'edit', ...shellTools, 'grep', 'find', 'ls',
    WORKSPACE_INFO_TOOL_NAME, ...codeIntelTools, ...PEER_TOOL_NAMES,
  ];
}

/** UC-04: estimated schema tokens of bare tool names (OI-4 name estimate). */
export function tokensOfNames(names: readonly string[]): number {
  return names.reduce((sum, name) => sum + estimateToolSchemaTokens({ name }), 0);
}

async function resolveExtensionToolNames(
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

async function resolveBridgeTools(
  opts: SessionHostOptions,
  getEnginePin?: () => EngineSessionPin | undefined,
): Promise<AgentTool[]> {
  if (!(opts.mcpBridge instanceof McpBridge)) {
    debugLog('[PiSessionHost] mcp bridge absent — bridge tools omitted (degraded)');
    return [];
  }
  const bridge = opts.mcpBridge;
  const bridgeOpts = { allowDynamicChaining: true, getEnginePin };
  let tools = await buildMcpBridgeAgentToolsLive(bridge, bridgeOpts);
  for (let attempt = 0; attempt < 3 && tools.length === 0 && bridge.isAvailable(); attempt++) {
    await new Promise((r) => setTimeout(r, 400));
    tools = await buildMcpBridgeAgentToolsLive(bridge, bridgeOpts);
  }
  if (tools.length > 0) {
    debugLog(`[PiSessionHost] mcp live tools: ${tools.length} from tools/list`);
    return tools;
  }
  const fallback = buildMcpBridgeAgentTools(bridge, bridgeOpts);
  debugLog(`[PiSessionHost] mcp live tools unavailable — static fallback: ${fallback.length}`);
  return fallback;
}

/**
 * SA4E-355 Task 4 (UC-04): role-aware loadout — extension/MCP names are
 * filtered by role + phase under the schema-token cap. Core file tools
 * (and 5 CORE_ENGINE_TOOLS when enginePin is active) are NEVER dropped (BR-06).
 */
export async function buildSessionLoadout(
  budget: ContextBudget,
  opts: SessionHostOptions,
  getEnginePin?: () => EngineSessionPin | undefined,
): Promise<{ baseTools: string[]; extNames: string[]; bridgeTools: AgentTool[]; loadout: ReturnType<typeof buildSessionToolLoadout> }> {
  const pin = getEnginePin?.();
  const hasEngineRun = Boolean(pin?.runId);
  const hasEnginePin = Boolean(pin?.runId || (pin?.sessionId && pin?.indexSnapshotId));
  const baseTools = getSessionToolLoadout(opts.workspaceRoot, { engineSandboxActive: hasEngineRun, enginePinned: hasEnginePin });
  const skipExt = hasEnginePin || (opts.nCtxDetected !== undefined && budget.nCtx <= SMALL_CONTEXT_WINDOW_THRESHOLD);
  const extNames = await resolveExtensionToolNames(opts.workspaceRoot, hasEngineRun, skipExt);
  const allBridgeTools = await resolveBridgeTools(opts, getEnginePin);
  // DEFECT-CHAT16K-04: on small tier (<=16K) with active enginePin, restrict MCP
  // bridge tools to the 5 CORE_ENGINE_TOOLS so extra MCP schemas don't bloat static baseline.
  const smallTierPinned = hasEnginePin && budget.nCtx <= SMALL_CONTEXT_WINDOW_THRESHOLD;
  const bridgeTools = smallTierPinned ? allBridgeTools.filter((t) => isCoreEngineTool(t.name)) : allBridgeTools;
  const baseSet = new Set(baseTools);
  const bridgeDynamicNames = smallTierPinned ? [] : bridgeTools.map((t) => t.name).filter(isDiscoveryTool);
  const bridgeConcreteNames = smallTierPinned ? [] : bridgeTools.map((t) => t.name).filter((n) => !isDiscoveryTool(n) && !baseSet.has(n));
  const mcpPool = smallTierPinned ? [] : [...extNames.filter((n) => !baseSet.has(n)), ...bridgeConcreteNames];
  const loadout = buildSessionToolLoadout({
    role: opts.role,
    phase: opts.phase,
    schemaTokenCap: toolSchemaTokenCap(budget),
    coreTools: nameTools(baseTools),
    discoveryTools: nameTools(bridgeDynamicNames),
    mcpTools: nameTools(mcpPool),
  });
  return { baseTools, extNames, bridgeTools, loadout };
}
