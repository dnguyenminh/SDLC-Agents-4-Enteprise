/**
 * SA4E-445 PHẦN 9 — the CONTEXT of ONE session host.
 *
 * (Split out of create-host.ts — one concern per file, the repo standard keeps
 * every file inside 200 lines and every function inside 20.)
 *
 * The context = the PROMPT (persona + role), the GOVERNANCE (budget + tier),
 * the ENGINE context (RepoMap + scratchpad) and the TOOL loadout.
 *
 * The GATE (which MEASURES this context and may escalate it) lives in
 * create-host-gate.ts; the SESSION assembly (resource loader + tools + the
 * SDK session) lives in create-host-assembly.ts.
 */
import * as path from 'node:path';
import { debugLog } from '../../debug-logger';
import { DEFAULT_AGENT_PROMPT, getSystemPromptForRole, resolveAgentRole } from '../../pi-agent/agent-configurator.js';
import { buildWorkspaceSystemPrompt } from '../pi-coding-tools.js';
import { buildLeafWorkerSystemPrompt } from '../peer/leaf-worker-prompt.js';
import { buildSmallTierCoordinatorPrompt, shouldUseSlimCoordinatorPrompt } from '../peer/small-tier-coordinator-prompt.js';
import { buildDeclarativePromptDigest } from '../../pi-agent/declarative-agent-spec.js';
import { createSkeletonRuntime } from '../skeleton/skeleton-wiring.js';
import { resolveSessionGovernance } from './governance.js';
import { resolvePersonaForTier } from './persona-tier.js';
import { allEngineContextFiles, initEngineContext } from './engine-context.js';
import { buildSessionLoadout } from './loadout.js';
import { configureProportionalCompactionInMemory, disableCompactionInMemory, type CompactionStaticTokensHolder } from './session-eviction-hook.js';
import { isCompactCoordinatorHost } from './coordinator-compact-policy.js';
import { createModelRuntime } from './model-resolution.js';
import type { AgentTool } from '@earendil-works/pi-agent-core';
import type { ContextBudget } from '../../pi-agent/models/ContextBudget';
import type { LoadoutResult } from '../../pi-agent/tool-loadout.js';
import type { EngineSessionContext, EngineVirtualContextFile } from './engine-context.js';
import type { SkeletonRuntime } from '../skeleton/skeleton-wiring.js';
import type { SessionHostOptions, SessionTier } from './types.js';

type PiCoding = typeof import('@earendil-works/pi-coding-agent');

/**
 * SA4E-445 Z1: the context window at/below which a peer worker is a LEAF
 * reviewer and gets the short system prompt instead of the full one.
 */
const LEAF_WORKER_MAX_NCTX = 16384;

/** The governance half of the context (the prompt + the budget + the tier). */
export interface HostGovernance {
  workspacePrompt: string;
  tierPersona?: string;
  budget: ContextBudget;
  shouldCompress: boolean;
  tier: SessionTier;
  settingsManager: unknown;
  sessionManager: unknown;
  /** dot 8.6 Muc 2: the measured static prefix (filled later by the gate). */
  compactionStaticTokens: CompactionStaticTokensHolder;
}

/** The runtime half of the context (the engine files + the skeleton). */
export interface HostRuntime {
  engineCtx: EngineSessionContext;
  engineFiles: EngineVirtualContextFile[];
  skeletonRuntime: SkeletonRuntime;
}

/** The loadout half of the context (the tools this session may call). */
export interface HostLoadout {
  baseTools: string[];
  bridgeTools: AgentTool[];
  loadout: LoadoutResult;
}

/** EVERY resolved part of ONE host (the input of the gate + the assembly). */
export interface HostParts {
  piCoding: PiCoding;
  opts: SessionHostOptions;
  agentDir: string;
  modelRuntime: unknown;
  model: unknown;
  governance: HostGovernance;
  runtime: HostRuntime;
  loadout: HostLoadout;
}

/** The workspace prompt (+ the role prompt) of ONE host. */
export function resolveWorkspacePrompt(opts: SessionHostOptions): string {
  const base = buildWorkspaceSystemPrompt(opts.workspaceRoot);
  const persona = opts.personaBody?.trim();
  if (persona) {
    debugLog(`[PiSessionHost] persona injected for agent ${opts.activeAgentId ?? '(unknown)'} (${persona.length} chars)`);
    return `${base}\n\n--- Agent Persona ---\n${persona}`;
  }
  // SA4E-445 item 1: no explicit persona → fall back to the canonical role
  // prompt so an agent without a personaBody still gets its specialty
  // guidance (previously every such agent ran on the generic prompt).
  const role = resolveAgentRole(opts.role);
  if (role) {
    const rolePrompt = getSystemPromptForRole(role);
    if (rolePrompt && rolePrompt !== DEFAULT_AGENT_PROMPT) {
      debugLog(`[PiSessionHost] role prompt injected for ${role}`);
      return `${base}\n\n--- Role Prompt (${role}) ---\n${rolePrompt}`;
    }
  }
  return base;
}

/** The SDK session managers of ONE host (the test doubles win). */
export function initSessionManagers(
  piCoding: PiCoding,
  opts: SessionHostOptions,
  agentDir: string,
): { settingsManager: unknown; sessionManager: unknown } {
  const settingsManager = (opts.settingsManager as never) ?? piCoding.SettingsManager.create(opts.workspaceRoot, agentDir);
  try {
    (settingsManager as { setImageAutoResize?: (v: boolean) => void })?.setImageAutoResize?.(false);
  } catch { /* best-effort — test mocks lack this method */ }
  const sessionDir = path.join(opts.workspaceRoot, '.code-intel', 'sessions');
  const sessionManager = (opts.sessionManager as never) ?? piCoding.SessionManager.create(opts.workspaceRoot, sessionDir);
  return { settingsManager, sessionManager };
}

/** The persona + the workspace prompt of ONE host (the leaf worker gets the short one). */
export async function resolvePromptParts(
  opts: SessionHostOptions, model: unknown,
): Promise<{ workspacePrompt: string; tierPersona?: string }> {
  const detectedNCtx = opts.nCtxDetected ?? (model as { contextWindow?: number }).contextWindow;
  // SA4E-445 live `9b9af7b5` (P0): the leaf decision MUST match `isLeafReviewWorker`
  // (loadout.ts) EXACTLY — a read-only review worker is a leaf worker even when the
  // window was not probed yet (the old window-only check booted stale workers with
  // the FULL 42 KB prompt ⇒ `400 exceed_context_size_error` on turn 0).
  const leafWorkerPrompt = opts.isPeerWorker === true
    && (opts.readOnly === true || (detectedNCtx ?? LEAF_WORKER_MAX_NCTX) <= LEAF_WORKER_MAX_NCTX);
  // dot 8.7.1/8.7.2: the compact prompt is CONTINUOUS up to usable <= 28_500; pass
  // the EFFECTIVE window so a catalog-declared window still triggers it.
  const slimCoordinator = shouldUseSlimCoordinatorPrompt(opts, model)
    || isCompactCoordinatorHost({ ...opts, nCtxDetected: detectedNCtx });
  const tierPersona = (leafWorkerPrompt || slimCoordinator) ? undefined : await resolvePersonaForTier(opts, detectedNCtx);
  const workspacePrompt = leafWorkerPrompt
    ? buildLeafWorkerSystemPrompt(opts.workspaceRoot, opts.role)
    : slimCoordinator
      ? (opts.personaBody?.trim()
          ? buildDeclarativePromptDigest(opts.personaBody, {
              workspaceRoot: opts.workspaceRoot, role: opts.role,
              declaredTools: opts.declaredTools, delegation: opts.delegation,
              doneCriteria: opts.doneCriteria, checks: opts.checks, stopRules: opts.stopRules,
            })
          : buildSmallTierCoordinatorPrompt(opts.workspaceRoot, opts.role))
      : resolveWorkspacePrompt({ ...opts, personaBody: tierPersona });
  return { workspacePrompt, tierPersona };
}

/** The governance of ONE host (the prompt + the budget + the tier + the managers). */
export async function resolveHostGovernance(
  piCoding: PiCoding, opts: SessionHostOptions, model: unknown, agentDir: string,
): Promise<HostGovernance> {
  const { settingsManager: rawSettingsManager, sessionManager } = initSessionManagers(piCoding, opts, agentDir);
  const { workspacePrompt, tierPersona } = await resolvePromptParts(opts, model);
  const { budget, shouldCompress, tier } = resolveSessionGovernance(
    piCoding, opts, model, opts.workspaceRoot, agentDir, workspacePrompt,
  );
  // DEFECT-CHAT16K-10: small tier (<=16K) disables the SDK auto-compaction
  // in-memory (deterministic SA4E-421 eviction owns context control).
  // SA4E-454 dot 8.5 Muc 1: a HIGH window (>16K) instead gets PROPORTIONAL
  // compaction (80% high-water, ~15% recent kept) — the SDK defaults never
  // shrank the context (dogfood `dfbfb54d`: 9/11 workers aborted 35–58%).
  // dot 8.6 Muc 2: the compaction settings also subtract the MEASURED static
  // prefix — the holder is filled by the budget gate AFTER this point (lazy).
  const compactionStaticTokens: CompactionStaticTokensHolder = {};
  const settingsManager = rawSettingsManager && typeof rawSettingsManager === 'object'
    ? (tier === 'small'
      ? disableCompactionInMemory(rawSettingsManager as object)
      : configureProportionalCompactionInMemory(rawSettingsManager as object, budget, () => compactionStaticTokens.value))
    : rawSettingsManager;
  return { workspacePrompt, tierPersona, budget, shouldCompress, tier, settingsManager, sessionManager, compactionStaticTokens };
}

/** The engine context + the skeleton runtime of ONE host. */
export async function resolveHostRuntime(opts: SessionHostOptions, budget: ContextBudget): Promise<HostRuntime> {
  // DEFECT-LIVE-01: init engineCtx first; skip legacy skeleton when engine RepoMap is pinned.
  const engineCtx = await initEngineContext(opts.engineSessionConfig, budget.staticBudget, undefined, {
    includeScratchpadHint: opts.enableScratchpadHint,
  });
  const engineFiles = allEngineContextFiles(engineCtx);
  const skeletonRuntime = createSkeletonRuntime(opts.mcpBridge);
  return { engineCtx, engineFiles, skeletonRuntime };
}

/** The tool loadout of ONE host (the core tools + the bridge tools). */
export async function resolveHostLoadout(
  budget: ContextBudget, opts: SessionHostOptions, engineCtx: EngineSessionContext,
): Promise<HostLoadout> {
  const { baseTools, bridgeTools, loadout } = await buildSessionLoadout(budget, opts, () => engineCtx.pin);
  return { baseTools, bridgeTools, loadout };
}

/**
 * Resolve EVERY part of ONE host (the SDK + the model + the governance + the
 * runtime + the loadout). The gate and the assembly consume this bundle.
 */
export async function prepareHostParts(opts: SessionHostOptions): Promise<HostParts> {
  const piCoding = await import('@earendil-works/pi-coding-agent');
  const agentDir = piCoding.getAgentDir();
  const { modelRuntime, model } = await createModelRuntime(piCoding, opts);
  const governance = await resolveHostGovernance(piCoding, opts, model, agentDir);
  const runtime = await resolveHostRuntime(opts, governance.budget);
  const loadout = await resolveHostLoadout(governance.budget, opts, runtime.engineCtx);
  return { piCoding, opts, agentDir, modelRuntime, model, governance, runtime, loadout };
}
