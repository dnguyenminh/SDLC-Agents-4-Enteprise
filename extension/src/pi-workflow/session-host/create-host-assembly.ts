/**
 * SA4E-445 PHẦN 9 — the ASSEMBLY of ONE session host.
 *
 * (Split out of create-host.ts — one concern per file, the repo standard keeps
 * every file inside 200 lines and every function inside 20.)
 *
 * The assembly = the RESOURCE LOADER (the context files the SDK sends), the
 * CUSTOM TOOLS (the session's tool set) and the SDK AGENT SESSION itself.
 */
import { debugLog } from '../../debug-logger';
import { DEFAULT_AUTO_CHUNK_CONFIG } from '../../pi-agent/context-budget-auto-split.js';
import { buildHostCustomTools, buildHostResourceLoader } from './host-resources.js';
import { tokensOfNames } from './loadout.js';
import { classifyIntent, filterLoadoutForIntent } from '../../pi-agent/intent-loadout-router.js';
import { getSessionTelemetry } from './session-parametric-telemetry.js';
import type { ToolLockState } from './session-tool-lock.js';
import type { CoordinatorGateState } from './coordinator-tool-gate.js';
import type { ContextBudget } from '../../pi-agent/models/ContextBudget';
import type { HostParts } from './create-host-context.js';
import type { HostGate } from './create-host-gate.js';

type PiCoding = typeof import('@earendil-works/pi-coding-agent');

/** The inputs of the assembly. */
export interface HostAssemblyInput {
  parts: HostParts;
  gate: HostGate;
  /** The peer tools + the digest LLM of this host. */
  peerToolDefs: unknown[];
  peerExtensionFactories: unknown[];
  /** True when the gate escalated to the core-only loadout. */
  effectiveMinLoadout: boolean;
  /** The effective tool-schema tokens reserved inside the static budget. */
  effectiveToolSchemaTokens: number;
  /** The model output ceiling (the small-context payload floor). */
  modelMaxTokens: number;
  /** SA4E-454 1B-D: shared synthesis-lock state (tool_call hook at nCtx>16K). */
  toolLockState?: ToolLockState;
  /** SA4E-454 1B-D: shared coordinator-gate state (tool_call hook at nCtx>16K). */
  coordinatorGateState?: CoordinatorGateState;
  /** SA4E-454 dot 8.5 Muc 2: the digest LLM of the DEEP compaction. */
  deepCompactionLlm?: unknown;
}

/**
 * The tool allowlist of ONE host.
 *
 * SA4E-445: min-loadout keeps core + discovery + small-tier-protected tools
 * (mem_search / get_curated_context / code_search) — they must NOT be dropped.
 */
export function buildAllowlist(
  effectiveMinLoadout: boolean,
  baseTools: readonly string[],
  fullLoadout: readonly string[],
  smallTierProtected: readonly string[] = [],
): string[] {
  const source = effectiveMinLoadout ? [...baseTools, ...smallTierProtected] : fullLoadout;
  return source.filter((n, i, all) => typeof n === 'string' && n && all.indexOf(n) === i);
}

/**
 * The host-owned tools a peer worker may call (the CUSTOM tools).
 *
 * SA4E-445 PHẦN 11 (EE9) — THE EMPTY TOOL SET:
 *   `submit_finding` is a CUSTOM tool (mounted by `buildHostCustomTools`),
 *   so it is NOT part of the loadout — a non-leaf worker (32K+, not
 *   read-only) had it in its custom tools but NOT in the allowlist, so it
 *   was INACTIVE: the worker could never record a finding (the Z3 path was
 *   dead outside the leaf set) and the synthesis lock kept an EMPTY schema
 *   set — the exact cause of the raw `<tool_call>` XML (DD3).
 */
export const HOST_OWNED_WORKER_TOOLS: readonly string[] = ['submit_finding', 'kb_batch_index', 'audit_loc'];

/**
 * The allowlist + the mounted host-owned tools (the custom tools are enabled).
 *
 * @param allowlist - The loadout allowlist.
 * @param customTools - The mounted custom tools (the SDK registers them).
 */
export function withMountedTools(
  allowlist: readonly string[],
  customTools: readonly unknown[],
  opts?: { chatInput?: string; nCtx?: number },
): string[] {
  const mounted = new Set(customTools.map((t) => String((t as { name?: unknown })?.name ?? '')));
  const extra = HOST_OWNED_WORKER_TOOLS.filter((n) => mounted.has(n) && !allowlist.includes(n));
  const combined = [...allowlist, ...extra];
  if (!opts?.chatInput) return combined;
  const descs = customTools.map((t) => ({ name: String((t as { name?: unknown })?.name ?? ''), description: (t as { description?: string })?.description }));
  return filterLoadoutForIntent(combined, classifyIntent(opts.chatInput, descs), opts.nCtx);
}

/** The output ceiling of the model (the provider value, else a budget share). */
export function resolveModelMaxTokens(model: unknown, budget: ContextBudget): number {
  const rawModelMax = (model as { maxTokens?: number; maxOutputTokens?: number } | undefined)?.maxTokens
    ?? (model as { maxOutputTokens?: number } | undefined)?.maxOutputTokens;
  if (typeof rawModelMax === 'number' && rawModelMax > 0) return Math.floor(rawModelMax);
  return Math.max(budget.reserveOutput, Math.floor(budget.nCtx * 0.25));
}

/**
 * SA4E-454 dot 8.4.1 Muc 1 — the model handed to `createAgentSession`: a clone
 * whose `contextWindow` is the RESOLVED budget window (never the stale registry
 * value) + the resolved output ceiling. The registry fallback (16384) made
 * pi-ai squeeze `max_tokens` to 1 on a 32K server (dogfood 2026-12-16); the
 * original registry object is NEVER mutated.
 */
export function modelForSession(model: unknown, budget: ContextBudget): unknown {
  if (!model || typeof model !== 'object' || !(budget.nCtx > 0)) return model;
  return {
    ...(model as Record<string, unknown>),
    contextWindow: budget.nCtx,
    maxTokens: resolveModelMaxTokens(model, budget),
  };
}

/** The loader params of ONE host (from the assembly input + the parts). */
function loaderParamsOf(input: HostAssemblyInput): Record<string, unknown> {
  const { parts, gate } = input;
  const { opts, governance, runtime } = parts;
  return {
    opts, agentDir: parts.agentDir, settingsManager: governance.settingsManager,
    workspacePrompt: governance.workspacePrompt, budget: governance.budget,
    steeringBudget: gate.steeringBudget, tierSmall: gate.tierSmall,
    finalCompress: gate.finalCompress, peerExtensionFactories: input.peerExtensionFactories,
    skeletonRuntime: runtime.skeletonRuntime, sections: gate.sections,
    engineCtx: runtime.engineCtx, engineFiles: runtime.engineFiles,
    toolSchemaTokens: input.effectiveToolSchemaTokens,
    dropSteeringEscalated: gate.gate.outcome.escalations.includes('drop-steering'),
    modelMaxTokens: input.modelMaxTokens,
    // SA4E-445 B1: the loop judge runs on the session's OWN provider.
    judgeModels: parts.modelRuntime as never,
    judgeModel: parts.model as never,
    toolLockState: input.toolLockState,
    coordinatorGateState: input.coordinatorGateState,
    // SA4E-454 dot 8.5 Muc 2: the REAL deep compaction (session_before_compact).
    deepCompactionLlm: input.deepCompactionLlm,
  };
}

/** The resource loader of ONE host (the context files the SDK sends). */
export function buildLoader(input: HostAssemblyInput): unknown {
  const { parts } = input;
  return buildHostResourceLoader(parts.piCoding, loaderParamsOf(input) as never);
}

/** The custom tools of ONE host (the session's tool set). */
export function buildTools(input: HostAssemblyInput): unknown[] {
  const { parts } = input;
  const sessionKey = parts.opts.tabId ?? parts.opts.workspaceRoot;
  return buildHostCustomTools(parts.piCoding, {
    opts: parts.opts, skeletonRuntime: parts.runtime.skeletonRuntime,
    bridgeTools: parts.loadout.bridgeTools, peerToolDefs: input.peerToolDefs,
    getEnginePin: () => parts.runtime.engineCtx.pin,
    getStatusOpts: () => ({ nCtx: parts.governance.budget.nCtx, maxTokens: input.modelMaxTokens, cEff: getSessionTelemetry(sessionKey).getCEff() }),
  });
}

/** The SDK agent session of ONE host. */
export async function createAgentSession(
  input: HostAssemblyInput, resourceLoader: unknown, customTools: unknown[], allowlist: readonly string[],
): Promise<unknown> {
  const { parts } = input;
  const { session } = await parts.piCoding.createAgentSession({
    cwd: parts.opts.workspaceRoot, modelRuntime: parts.modelRuntime as never,
    model: modelForSession(parts.model, parts.governance.budget) as never,
    resourceLoader: resourceLoader as never, sessionManager: parts.governance.sessionManager as never,
    settingsManager: parts.governance.settingsManager as never, customTools: customTools as never,
    tools: allowlist as string[],
  });
  return session;
}

/** The SDK session-file accessor of ONE host. */
export function sessionFileAccessor(sessionManager: unknown): () => string | undefined {
  return () => {
    try { return (sessionManager as { getSessionFile?: () => string })?.getSessionFile?.(); } catch { return undefined; }
  };
}

/** Log the resolved allowlist (the diagnostics of the tool set). */
export function logAllowlist(allowlist: readonly string[]): void {
  debugLog(`[PiSessionHost] tool allowlist: ${allowlist.length} names`);
}

/** The effective tool-schema tokens of ONE host (the min-loadout reserves less). */
export function effectiveSchemaTokens(parts: HostParts, effectiveMinLoadout: boolean): number {
  return effectiveMinLoadout
    ? tokensOfNames(parts.loadout.baseTools)
    : parts.loadout.loadout.schemaTokens;
}

/** True when this host falls back to the core-only tool loadout. */
export function isMinLoadout(parts: HostParts, gateMinLoadout: boolean): boolean {
  const { governance } = parts;
  const autoLean = governance.tier === 'small' && governance.budget.nCtx <= 4096
    && DEFAULT_AUTO_CHUNK_CONFIG.leanLoadout;
  return gateMinLoadout || autoLean;
}
