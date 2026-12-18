/**
 * SA4E-454 — the tool POOLS of the session loadout.
 *
 * Split out of `loadout.ts` so that file stays inside the repo standard
 * (≤200 lines/file, ≤20 logical SLOC/function). The behaviour is UNCHANGED —
 * only the file boundary moved.
 */
import type { AgentTool } from '@earendil-works/pi-agent-core';
import { isCoreEngineTool, isDiscoveryTool, isSmallTierBridgeTool } from '../../pi-agent/extensions/tool-definitions';
import { debugLog } from '../../debug-logger';
import { ToolEvidenceStore } from '../economizer/tool-evidence.js';
import { LEAF_WORKER_BRIDGE_TOOLS } from './loadout-base-tools.js';

/** The flags that decide WHICH bridge tools the host keeps. */
export interface BridgeToolFilterFlags {
  hasEnginePin: boolean;
  leafWorker: boolean;
  compactProfile: boolean;
  isPeerWorker: boolean;
}

/**
 * The bridge tools the host keeps.
 *
 * DEFECT-CHAT16K-04: on the compact profile (<=16K), restrict MCP bridge
 * tools to the small-tier set (core engine + code intel + the discovery
 * pair) so heavy MCP schemas don't bloat the static baseline.
 * find_tools / execute_dynamic_tool are explicitly KEPT (user decision) —
 * they are the dynamic-tool escape hatch.
 * SA4E-445: PEER WORKERS drop the discovery pair — they use concrete tools and
 * the schemas are heavy; this keeps the worker's static context within budget.
 */
export function filterBridgeTools(all: AgentTool[], flags: BridgeToolFilterFlags): AgentTool[] {
  return all.filter((t) => {
    if (!flags.hasEnginePin && isCoreEngineTool(t.name)) return false;
    // SA4E-454 dot 8.7.19 (user decision): a PEER WORKER keeps the FULL MCP set
    // (find_tools / execute_dynamic_tool / code-intel / jira / …), not just the
    // 2-tool leaf pair — workers coordinate + recall findings like the root.
    // SA4E-454 dot 8.7.20: EXCEPT on the compact (≤16K) profile — a 16K window
    // cannot afford the full schema set, so small-tier workers stay on the lean
    // 2-tool leaf set (the schema-token cap alone is not enough protection).
    if (flags.isPeerWorker && !flags.compactProfile) return true;
    // SA4E-445 Z1: the leaf review worker keeps ONLY code_search + mem_search.
    if (flags.leafWorker) return LEAF_WORKER_BRIDGE_TOOLS.includes(t.name);
    if (!flags.compactProfile) return true;
    if (!isSmallTierBridgeTool(t.name)) return false;
    if (flags.isPeerWorker && isDiscoveryTool(t.name)) return false;
    return true;
  });
}

/** The MCP pool of the host (the extension names + the concrete bridge names). */
export function buildMcpPool(
  baseTools: readonly string[],
  extNames: readonly string[],
  bridgeTools: readonly AgentTool[],
): { bridgeDynamicNames: string[]; mcpPool: string[] } {
  const baseSet = new Set(baseTools);
  const bridgeDynamicNames = bridgeTools.map((t) => t.name).filter(isDiscoveryTool);
  const bridgeConcreteNames = bridgeTools.map((t) => t.name).filter((n) => !isDiscoveryTool(n) && !baseSet.has(n));
  return {
    bridgeDynamicNames,
    mcpPool: [...extNames.filter((n) => !baseSet.has(n)), ...bridgeConcreteNames],
  };
}

/**
 * The pool AFTER the evidence pruning.
 *
 * SA4E-445 B2: evidence pruning — a tool that was LOADED but never USED,
 * session after session, is dropped from the loadout that follows. The
 * evidence is learned per workspace AND role, so a tool the BA role never
 * calls is not pruned for the DEV role that calls it every day. The core
 * work surface, the discovery pair and the code-intel tools are protected.
 */
export function pruneByEvidence(mcpPool: string[], workspaceRoot: string, role: string | undefined): string[] {
  const evidenceStore = ToolEvidenceStore.load({ workspaceRoot, role });
  const excluded = new Set(evidenceStore.exclusions(mcpPool));
  const keptPool = mcpPool.filter((name) => !excluded.has(name));
  if (excluded.size > 0) {
    debugLog(`[PiSessionHost] tool evidence pruning: dropped ${excluded.size} unused tool(s): ${[...excluded].join(', ')}`);
  }
  return keptPool;
}
