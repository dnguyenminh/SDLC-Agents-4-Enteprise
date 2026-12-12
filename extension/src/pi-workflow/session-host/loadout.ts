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
import { isCoreEngineTool, isDiscoveryTool, isSmallTierBridgeTool } from '../../pi-agent/extensions/tool-definitions';
import { getPiExtensionAgentTools } from '../pi-extension-runtime.js';
import { ToolEvidenceStore } from '../economizer/tool-evidence.js';
import { WORKSPACE_INFO_TOOL_NAME } from '../workspace-info-tool.js';
import { SANDBOX_EXEC_TOOL_NAME } from './engine-safe-tools.js';
import { PEER_TOOL_NAMES, getMaxPeerDepth } from '../peer/constants.js';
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

/**
 * SA4E-445 Z1 — the MINIMAL tool set of a leaf review worker (Factor 10).
 *
 * Measured on the real 16K transcript (`14-00-31-412`): the worker was
 * offered 20 tools = 14.372 chars of schemas + 3.388 chars of `<rules>`
 * about the 9 coordinator `peer_*` tools it never used. The leaf set keeps
 * exactly the four tools a reviewer needs, plus the two MCP bridges below.
 */
export const LEAF_WORKER_TOOLS: readonly string[] = ['read_code_block', 'grep', 'ls', 'submit_finding'];

/** SA4E-445 Z1 — the only MCP bridge tools a leaf review worker keeps. */
export const LEAF_WORKER_BRIDGE_TOOLS: readonly string[] = ['code_search', 'mem_search'];

/** The loadout options that decide whether a host is a LEAF review worker. */
export interface LeafWorkerFlags {
  isPeerWorker?: boolean;
  isSmallTier?: boolean;
  readOnly?: boolean;
}

/**
 * SA4E-445 Z1 — is this host a LEAF review worker?
 *
 * A peer worker on a small tier (or ANY read-only peer worker) has no use for
 * the 9 coordinator `peer_*` tools: they cost 3.388 chars of `<rules>` and
 * 14.372 chars of schemas on a window that has only ~2.000 free tokens.
 */
export function isLeafReviewWorker(opts?: LeafWorkerFlags): boolean {
  return Boolean(opts?.isPeerWorker && (opts?.isSmallTier || opts?.readOnly));
}

export function getSessionToolLoadout(
  _workspaceRoot: string,
  opts?: { engineSandboxActive?: boolean; enginePinned?: boolean; isSmallTier?: boolean; isPeerWorker?: boolean; readOnly?: boolean; depth?: number },
): string[] {
  // SA4E-445 Z1: the leaf review worker gets the minimal set and NOTHING else.
  if (isLeafReviewWorker(opts)) return [...LEAF_WORKER_TOOLS];
  const shellTool = process.platform === 'win32' ? 'powershell' : 'bash';
  const enginePinned = Boolean(opts?.enginePinned || opts?.engineSandboxActive);
  // SA4E-424: when enginePin is active, omit raw unsandboxed powershell/bash
  // so the model cannot bypass sandbox_exec. Legacy/offline callers keep shellTool.
  const shellTools = opts?.engineSandboxActive ? [SANDBOX_EXEC_TOOL_NAME] : [shellTool, SANDBOX_EXEC_TOOL_NAME];
  // SA4E-411 DEFECT-LIVE-01: when enginePin is active, the 5 CORE_ENGINE_TOOLS are
  // non-negotiable minimum tools (never stripped by min-loadout) and legacy read_method
  // is omitted to save tool-schema tokens. Unpinned behavior is unchanged.
  const codeIntelTools = enginePinned
    ? [...CORE_ENGINE_TOOLS]
    : // SA4E-445: workers have no engine pin, but read_code_block is CLIENT-side
      // (needs only the locator + bridge) — expose it so workers read targeted
      // symbol ranges instead of whole files. The SDK-only engine tools
      // (search_symbols / get_file_skeleton / query_call_graph / get_repo_map)
      // stay engine-gated; workers use code_search + read_code_block.
      ['read_method', 'read_code_block'];
  // SA4E-445: peer tools follow the EXPLICIT peer-worker flag + recursion depth.
  // - Coordinator (user tab): keeps the full peer_* set on EVERY tier.
  // - Peer worker (spawnedByPeer): KEEPS peer_* while depth < MAX_PEER_DEPTH so a
  //   sub-agent can delegate further (recursive team). At max depth they are
  //   stripped (leaf) so the recursion is bounded, not an infinite fan-out.
  const peerTools =
    opts?.isPeerWorker && (opts?.depth ?? 0) >= getMaxPeerDepth() ? [] : [...PEER_TOOL_NAMES];
  // SA4E-445 P2 (§11.9): READ-ONLY review workers get NO mutating tools —
  // write/edit/shell would let a review tier modify the repo it reviews.
  const mutatingTools = opts?.isPeerWorker && opts?.readOnly
    ? []
    : ['write', 'edit', ...shellTools];
  return [
    'read', ...mutatingTools, 'grep', 'find', 'ls',
    WORKSPACE_INFO_TOOL_NAME, ...codeIntelTools, ...peerTools,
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
  contextLength?: number,
): Promise<AgentTool[]> {
  if (!(opts.mcpBridge instanceof McpBridge)) {
    debugLog('[PiSessionHost] mcp bridge absent — bridge tools omitted (degraded)');
    return [];
  }
  const bridge = opts.mcpBridge;
  // SA4E-445: contextLength lets read_code_block scale its window to the model.
  const bridgeOpts = { allowDynamicChaining: true, getEnginePin, contextLength };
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
  const isSmallTier = budget.nCtx <= SMALL_CONTEXT_WINDOW_THRESHOLD;
  // SA4E-445 item 3: explicit flag set by peer_spawn_* (registry spawnedByPeer).
  // The old `tabId.length > 20` heuristic false-positived on the user tab (also
  // a UUID) and stripped peer_spawn_* from the coordinator on 16K.
  const isPeerWorker = opts.isPeerWorker === true;
  // SA4E-445 Z1: a leaf review worker keeps ONLY the 2 core MCP bridges
  // (code_search + mem_search) and no extension tools — every extra schema
  // is paid for on every turn of a 16K window.
  const leafWorker = isLeafReviewWorker({ isPeerWorker, isSmallTier, readOnly: opts.readOnly === true });

  const baseTools = getSessionToolLoadout(opts.workspaceRoot, {
    engineSandboxActive: hasEngineRun,
    enginePinned: hasEnginePin,
    isSmallTier,
    isPeerWorker,
    readOnly: opts.readOnly === true,
    depth: opts.depth,
  });
  // SA4E-445 (user decision): extension tools are KEPT on small tier — only an
  // engine pin (heavy snapshot wiring) skips them. The schema-token cap in
  // buildSessionToolLoadout is the safety valve that trims by priority.
  const skipExt = hasEnginePin || leafWorker;
  const extNames = await resolveExtensionToolNames(opts.workspaceRoot, hasEngineRun, skipExt);
  const allBridgeTools = await resolveBridgeTools(opts, getEnginePin, budget.nCtx);
  // DEFECT-CHAT16K-04: on small tier (<=16K), restrict MCP bridge tools to the
  // small-tier set (core engine + code intel + the discovery pair) so heavy MCP
  // schemas don't bloat the static baseline. find_tools / execute_dynamic_tool
  // are explicitly KEPT (user decision) — they are the dynamic-tool escape hatch.
  // SA4E-445: PEER WORKERS drop the discovery pair — they use concrete tools and
  // the schemas are heavy; this keeps the worker's static context within budget.
  const bridgeTools = allBridgeTools.filter((t) => {
    if (!hasEnginePin && isCoreEngineTool(t.name)) return false;
    // SA4E-445 Z1: the leaf review worker keeps ONLY code_search + mem_search.
    if (leafWorker) return LEAF_WORKER_BRIDGE_TOOLS.includes(t.name);
    if (!isSmallTier) return true;
    if (!isSmallTierBridgeTool(t.name)) return false;
    if (isPeerWorker && isDiscoveryTool(t.name)) return false;
    return true;
  });
  const baseSet = new Set(baseTools);
  const bridgeDynamicNames = bridgeTools.map((t) => t.name).filter(isDiscoveryTool);
  const bridgeConcreteNames = bridgeTools.map((t) => t.name).filter((n) => !isDiscoveryTool(n) && !baseSet.has(n));
  const mcpPool = [...extNames.filter((n) => !baseSet.has(n)), ...bridgeConcreteNames];
  // SA4E-445 B2: evidence pruning — a tool that was LOADED but never USED,
  // session after session, is dropped from the loadout that follows. The
  // evidence is learned per workspace AND role, so a tool the BA role never
  // calls is not pruned for the DEV role that calls it every day. The core
  // work surface, the discovery pair and the code-intel tools are protected.
  const evidenceStore = ToolEvidenceStore.load({ workspaceRoot: opts.workspaceRoot, role: opts.role });
  const excluded = new Set(evidenceStore.exclusions(mcpPool));
  const keptPool = mcpPool.filter((name) => !excluded.has(name));
  if (excluded.size > 0) {
    debugLog(`[PiSessionHost] tool evidence pruning: dropped ${excluded.size} unused tool(s): ${[...excluded].join(', ')}`);
  }
  const loadout = buildSessionToolLoadout({
    role: opts.role,
    phase: opts.phase,
    schemaTokenCap: toolSchemaTokenCap(budget),
    coreTools: nameTools(baseTools),
    discoveryTools: nameTools(bridgeDynamicNames),
    mcpTools: nameTools(keptPool),
    isSmallTier,
  });
  return { baseTools, extNames, bridgeTools, loadout };
}
