/**
 * Tool loadout assembly for the PiAgentSessionHost (SA4E-336/355/360/364/367):
 * the OS-aware base allowlist, the role-aware loadout build, and the bare
 * name-token estimate used by the budget gate.
 *
 * The parts live in the sibling modules so every file stays inside the repo
 * standard (≤200 lines/file, ≤20 logical SLOC/function):
 *   - loadout-base-tools.ts    (the base allowlist + the leaf-worker set)
 *   - loadout-bridge-tools.ts  (the extension + the MCP bridge resolvers)
 *   - loadout-tool-pools.ts    (the bridge filter + the MCP pool + the pruning)
 *   - window-scaling-policy.ts (the loadout PROFILE of the window — SA4E-454)
 */
import type { AgentTool } from '@earendil-works/pi-agent-core';
import { buildSessionToolLoadout, nameTools, toolSchemaTokenCap } from '../../pi-agent/tool-loadout.js';
import { SMALL_CONTEXT_WINDOW_THRESHOLD } from '../../pi-agent/model-router.js';
import { proportionalToolSchemaCap } from '../../pi-agent/proportional-budget.js';
import { usableTokensOf, type ContextBudget } from '../../pi-agent/models/ContextBudget';
import type { EngineSessionPin, SessionHostOptions } from './types.js';
import { resolveBridgeTools, resolveExtensionToolNames } from './loadout-bridge-tools.js';
import { getSessionToolLoadout, isLeafReviewWorker } from './loadout-base-tools.js';
import { buildMcpPool, filterBridgeTools, pruneByEvidence } from './loadout-tool-pools.js';
import { compactMcpToolDescriptions } from './loadout-compact.js';
import { toolLoadoutProfileForWindow, type ToolLoadoutProfile } from './window-scaling-policy.js';
import { getLeanMediumMode } from '../../config/harness-settings.js';
import { classifyIntent, filterLoadoutForIntent, type IntentKind } from '../../pi-agent/intent-loadout-router.js';
import { filterLoadoutByDeclaredTools, parseAgentMarkdown } from '../../pi-agent/declarative-agent-spec.js';

export {
  LEAF_WORKER_TOOLS,
  LEAF_WORKER_BRIDGE_TOOLS,
  isLeafReviewWorker,
  getSessionToolLoadout,
  tokensOfNames,
} from './loadout-base-tools.js';
export type { LeafWorkerFlags } from './loadout-base-tools.js';

/**
 * SA4E-454 — the tool-loadout PROFILE of the window.
 *
 * The profile SCALES with the context window (compact-5 / lean-12 / standard /
 * full — RFC §3.2). The repo has NO distinct `lean-12` / `standard` / `full`
 * tool GROUPS yet, so the profile is COMPUTED and RETURNED (the host can act
 * on it) while the tool set itself keeps being shaped by the existing rules
 * (the 16K-only leaf-worker set, the role filter and the schema-token cap).
 *
 * `leanMediumMode` (default `true`): when true, lean-12 at 32K/64K; standard/full at ≥128K.
 */
export function sessionToolLoadoutProfile(nCtx: number | undefined): ToolLoadoutProfile {
  const leanMediumMode = getLeanMediumMode();
  return toolLoadoutProfileForWindow(nCtx, leanMediumMode);
}

/** The resolved shape of the host (the pin, the tier flags, the profile). */
interface LoadoutShape {
  hasEngineRun: boolean;
  hasEnginePin: boolean;
  isSmallTier: boolean;
  isPeerWorker: boolean;
  leafWorker: boolean;
  loadoutProfile: ToolLoadoutProfile;
  compactProfile: boolean;
}

/** The shape of the host (the pin, the tier flags and the loadout profile). */
function resolveLoadoutShape(budget: ContextBudget, opts: SessionHostOptions, pin?: EngineSessionPin): LoadoutShape {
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
  // SA4E-454: the loadout PROFILE scales with the window (compact-5 / lean-12
  // / standard / full). The repo has no distinct lean-12/standard/full tool
  // GROUPS yet, so the profile is computed + returned; the tool SET keeps being
  // shaped by the existing rules (leaf worker, role filter, schema-token cap).
  const leanMediumMode = getLeanMediumMode();
  const loadoutProfile = toolLoadoutProfileForWindow(budget.nCtx, leanMediumMode);
  return { hasEngineRun, hasEnginePin, isSmallTier, isPeerWorker, leafWorker, loadoutProfile, compactProfile: loadoutProfile === 'compact-5' };
}

/** The base allowlist of the host (the OS-aware + role-aware base set). */
function resolveBaseTools(opts: SessionHostOptions, shape: LoadoutShape): string[] {
  return getSessionToolLoadout(opts.workspaceRoot, {
    engineSandboxActive: shape.hasEngineRun,
    enginePinned: shape.hasEnginePin,
    isSmallTier: shape.isSmallTier,
    isPeerWorker: shape.isPeerWorker,
    readOnly: opts.readOnly === true,
    depth: opts.depth,
    accessMode: opts.accessMode,
  });
}

/** The extension names + the bridge tools of the host. */
async function resolveHostTools(
  opts: SessionHostOptions,
  getEnginePin: (() => EngineSessionPin | undefined) | undefined,
  budget: ContextBudget,
  shape: LoadoutShape,
): Promise<{ extNames: string[]; bridgeTools: AgentTool[] }> {
  // SA4E-445 (user decision): extension tools are KEPT on small tier — only an
  // engine pin (heavy snapshot wiring) skips them. The schema-token cap in
  // buildSessionToolLoadout is the safety valve that trims by priority.
  const skipExt = shape.hasEnginePin || shape.leafWorker;
  const extNames = await resolveExtensionToolNames(opts.workspaceRoot, shape.hasEngineRun, skipExt);
  const allBridgeTools = await resolveBridgeTools(opts, getEnginePin, budget.nCtx);
  const bridgeTools = compactMcpToolDescriptions(
    filterBridgeTools(allBridgeTools, {
      hasEnginePin: shape.hasEnginePin,
      leafWorker: shape.leafWorker,
      compactProfile: shape.compactProfile,
      isPeerWorker: shape.isPeerWorker,
    }),
    // SA4E-454 dot 8.7.21: on a compact (≤16K) window the tool descriptions +
    // nested schema prose are COMPACTED so the static context stays small.
    shape.compactProfile,
  );
  return { extNames, bridgeTools };
}

/**
 * SA4E-454 dot 8.7.1 Muc 2 — the schema-token cap of the loadout. A non-leaf
 * session uses the PROPORTIONAL cap (`min(25% staticBudget, 22% usable)`) so
 * the 30+ tool schemas can never push a small-window request past the window
 * (live `6d14a4b6`: 17,664 coordinator). A leaf review worker keeps the legacy
 * cap (it holds only the 2 core MCP bridges — the cap never binds). The core
 * tool groups (peer_*, worker_findings_recall, mem_search, code_search,
 * read_code_block, grep, ls) are protected by buildSessionToolLoadout (BR-06).
 */
function schemaCapFor(budget: ContextBudget, leafWorker: boolean, isPeerWorker: boolean): number {
  // SA4E-454 dot 8.7.19: a peer worker now holds the FULL MCP set, so it uses
  // the PROPORTIONAL cap (like a non-leaf) — the legacy leaf cap would trim the
  // full set down to nothing on a small window.
  return (leafWorker && !isPeerWorker)
    ? toolSchemaTokenCap(budget)
    : proportionalToolSchemaCap(usableTokensOf(budget), budget.staticBudget);
}

/** The final loadout (the role + phase filter under the schema-token cap). */
function buildFinalLoadout(
  opts: SessionHostOptions,
  budget: ContextBudget,
  baseTools: string[],
  bridgeDynamicNames: string[],
  keptPool: string[],
  compactProfile: boolean,
  leafWorker: boolean,
  isPeerWorker: boolean,
): ReturnType<typeof buildSessionToolLoadout> {
  return buildSessionToolLoadout({
    role: opts.role,
    phase: opts.phase,
    schemaTokenCap: schemaCapFor(budget, leafWorker, isPeerWorker),
    coreTools: nameTools(baseTools),
    discoveryTools: nameTools(bridgeDynamicNames),
    mcpTools: nameTools(keptPool),
    isSmallTier: compactProfile,
  });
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
): Promise<{ baseTools: string[]; extNames: string[]; bridgeTools: AgentTool[]; loadout: ReturnType<typeof buildSessionToolLoadout>; loadoutProfile: ToolLoadoutProfile; intent: IntentKind }> {
  const pin = getEnginePin?.();
  const shape = resolveLoadoutShape(budget, opts, pin);
  const baseTools = resolveBaseTools(opts, shape);
  const { extNames, bridgeTools: rawBridgeTools } = await resolveHostTools(opts, getEnginePin, budget, shape);
  const toolDescs = rawBridgeTools.map((t) => ({ name: t.name, description: t.description }));
  const intent = classifyIntent(opts.chatInput, toolDescs);
  const allowedBridgeNames = new Set(filterLoadoutForIntent(rawBridgeTools.map((t) => t.name), intent, budget.nCtx));
  const bridgeTools = intent !== 'general'
    ? rawBridgeTools.filter((t) => allowedBridgeNames.has(t.name))
    : rawBridgeTools;
  const { bridgeDynamicNames, mcpPool } = buildMcpPool(baseTools, extNames, bridgeTools);
  const keptPool = pruneByEvidence(mcpPool, opts.workspaceRoot, opts.role);
  const rawLoadout = buildFinalLoadout(opts, budget, baseTools, bridgeDynamicNames, keptPool, shape.compactProfile, shape.leafWorker, shape.isPeerWorker);
  const filtered = filterLoadoutForIntent(rawLoadout.loadout, intent, budget.nCtx);
  const filteredBase = intent !== 'general' ? filterLoadoutForIntent(baseTools, intent, budget.nCtx) : baseTools;
  const parsedSpec = opts.personaBody ? parseAgentMarkdown(opts.personaBody) : undefined;
  const declaredTools = opts.declaredTools ?? parsedSpec?.tools;
  const delegation = opts.delegation ?? parsedSpec?.delegation;
  const finalNames = (declaredTools?.length || delegation !== undefined)
    ? filterLoadoutByDeclaredTools(filtered, declaredTools, delegation)
    : filtered;
  const finalBase = (declaredTools?.length || delegation !== undefined)
    ? filterLoadoutByDeclaredTools(filteredBase, declaredTools, delegation)
    : filteredBase;
  const loadout = finalNames.length === rawLoadout.loadout.length ? rawLoadout : { ...rawLoadout, loadout: finalNames };
  return { baseTools: finalBase, extNames, bridgeTools, loadout, loadoutProfile: shape.loadoutProfile, intent };
}
