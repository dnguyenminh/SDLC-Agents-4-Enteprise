/**
 * SA4E-445 PHẦN 9 — the BUDGET GATE of ONE session host (split out of
 * create-host.ts — one concern per file, ≤200 lines/file).
 *
 * THE GATE MEASURES THE SAME CONTEXT THE HOST SENDS: the agents files are
 * compressed + capped BEFORE the measurement, like `composeAgentsFiles` does.
 */
import { debugLog } from '../../debug-logger';
import { halveSteeringCap } from '../../pi-agent/budget-gate.js';
import { DEFAULT_AUTO_CHUNK_CONFIG } from '../../pi-agent/context-budget-auto-split.js';
import { runSessionBudgetGate } from '../../pi-agent/session-budget-gate.js';
import { measureStaticTokensForProvider } from '../../pi-agent/token-counter.js';
import { estimateTokenCount } from '../../pi-agent/prompt-compressor.js';
import { loadSessionContextFiles } from './governance.js';
import { tokensOfNames } from './loadout.js';
import { computeMaxBaseAgentsTokens, SDK_BASE_PROMPT_RESERVE } from './agents-files-cap.js';
import { buildGateContextFiles, type GateContextFile } from './gate-context-files.js';
import { resolveHostSkeletonSections } from './host-resources.js';
import { proportionalSkeletonCap } from '../../pi-agent/proportional-budget.js';
import { usableTokensOf, type ContextBudget } from '../../pi-agent/models/ContextBudget';
import type { SessionGateResult } from '../../pi-agent/session-budget-gate.js';
import type { SkeletonSections } from '../skeleton/skeleton-types.js';
import type { HostParts } from './create-host-context.js';

/** SA4E-445: a peer worker's skeleton share is 30% of the static budget. */
export const WORKER_SKELETON_BUDGET_RATIO = 0.30;

/** A file the gate measures (the path is optional — the skeleton has none). */
export interface GateFile {
  path?: string;
  content: string;
}

/** The measured outcome of the budget gate. */
export interface HostGate {
  /** The files the gate measured (the same view the host sends). */
  gateFiles: GateFile[];
  /** The runtime-tokenizer count of the static assembly (undefined when unknown). */
  runtimeStaticCount: number | undefined;
  /** The gate result (the escalation flags + the steering budget). */
  gate: SessionGateResult;
  /** The skeleton sections the host injects. */
  sections: SkeletonSections;
  /** The effective compression flag (the gate may escalate it). */
  finalCompress: boolean;
  /** True on the small tier (<=16K). */
  tierSmall: boolean;
  /** The steering budget (halved when the gate dropped steering). */
  steeringBudget: ContextBudget;
}

/** The gate's VIEW of the project context files (the capped AGENTS.md family). */
function gateContextFiles(parts: HostParts): GateContextFile[] {
  const { opts, governance, runtime, loadout } = parts;
  const rawCtxFiles = loadSessionContextFiles(parts.piCoding, opts.workspaceRoot, parts.agentDir, opts.isPeerWorker);
  const maxBaseAgents = computeMaxBaseAgentsTokens({
    staticBudget: governance.budget.staticBudget,
    engineFiles: runtime.engineFiles,
    toolSchemaTokens: loadout.loadout.schemaTokens,
    workspacePrompt: governance.workspacePrompt,
    tierSmall: governance.tier === 'small', usable: usableTokensOf(governance.budget),
  });
  return buildGateContextFiles({
    files: rawCtxFiles,
    tierSmall: governance.tier === 'small',
    maxBaseAgentsTokens: maxBaseAgents,
    shouldCompress: governance.shouldCompress,
  });
}

/** The token sum of a set of context files. */
function tokensOfFiles(files: ReadonlyArray<{ content: string }>): number {
  return files.reduce((sum, file) => sum + estimateTokenCount(file.content), 0);
}

/** The static the COORDINATOR may spend on the skeleton (everything not reserved). */
function coordinatorSkeletonRemaining(parts: HostParts, gateCtxFiles: ReadonlyArray<{ content: string }>): number {
  const { governance, runtime, loadout } = parts;
  const reserved = tokensOfFiles(gateCtxFiles) + tokensOfFiles(runtime.engineFiles)
    + estimateTokenCount(governance.workspacePrompt) + loadout.loadout.schemaTokens
    + estimateTokenCount(governance.tierPersona ?? '') + SDK_BASE_PROMPT_RESERVE + 500;
  return Math.max(0, governance.budget.staticBudget - reserved);
}


/**
 * The static budget the skeleton may spend — skeleton + ctxFiles + engine +
 * wsPrompt + toolSchema <= staticBudget (SA4E-445); the dot 8.4 proportional
 * cap binds on top (14% coordinator [0, 12K] / 8% worker with a 1.2K floor).
 */
export function resolveSkeletonBudget(parts: HostParts, gateCtxFiles: ReadonlyArray<{ content: string }>): number {
  const { governance, opts } = parts;
  if (opts.isVerifier === true) return 0;
  const usable = usableTokensOf(governance.budget);
  const cap = proportionalSkeletonCap(usable, opts.isPeerWorker === true);
  if (cap <= 0) return 0;
  const remaining = opts.isPeerWorker
    ? Math.floor(governance.budget.staticBudget * WORKER_SKELETON_BUDGET_RATIO)
    : coordinatorSkeletonRemaining(parts, gateCtxFiles);
  return Math.max(0, Math.min(remaining, cap));
}

/** The files the gate measures (the context files + the skeleton + the engine). */
function assembledGateFiles(parts: HostParts, ctxFiles: GateContextFile[], sections: SkeletonSections): GateFile[] {
  return [
    ...ctxFiles,
    ...parts.runtime.skeletonRuntime.injector.gateEntries(sections),
    ...parts.runtime.engineFiles,
  ];
}

/** Run the budget gate over the assembled context files. */
function runGate(parts: HostParts, gateFiles: GateFile[], runtimeStaticCount: number | undefined): SessionGateResult {
  const { governance, loadout } = parts;
  return runSessionBudgetGate(governance.budget, {
    loadFiles: () => gateFiles,
    workspacePrompt: governance.workspacePrompt,
    toolSchemaTokens: loadout.loadout.schemaTokens,
    minToolSchemaTokens: tokensOfNames([...loadout.baseTools, ...loadout.loadout.smallTierProtected]),
    shouldCompress: governance.shouldCompress,
    runtimeStaticCount,
  });
}

/** The effective steering budget (halved when the gate dropped steering). */
function resolveSteeringBudget(gate: SessionGateResult, tierSmall: boolean): ContextBudget {
  return tierSmall && DEFAULT_AUTO_CHUNK_CONFIG.incrementalSteering
    ? halveSteeringCap(gate.steeringBudget)
    : gate.steeringBudget;
}

/** SA4E-445 diagnostics: the component breakdown pinpoints WHAT overflows. */
function logBudgetBreakdown(
  parts: HostParts, ctxFiles: GateContextFile[], sections: SkeletonSections,
  runtimeStaticCount: number | undefined,
): void {
  const { governance, runtime, loadout, opts } = parts;
  try {
    const skel = runtime.skeletonRuntime.injector.gateEntries(sections);
    debugLog(
      `[PiSessionHost] budget for ${opts.activeAgentId ?? '?'} (worker=${!!opts.isPeerWorker}): ` +
      `runtimeStatic=${runtimeStaticCount ?? 'n/a'}, toolSchema=${loadout.loadout.schemaTokens}, ` +
      `staticBudget=${governance.budget.staticBudget}, persona=${(governance.tierPersona ?? '').length}ch | ` +
      `parts: ctxFiles=${tokensOfFiles(ctxFiles)}, skeleton=${tokensOfFiles(skel)}, engine=${tokensOfFiles(runtime.engineFiles)}, ` +
      `wsPrompt=${estimateTokenCount(governance.workspacePrompt)}`
    );
  } catch { /* diagnostics must never break the turn */ }
}

/** The runtime-tokenizer count of the assembled static context. */
async function measureAssembly(
  parts: HostParts, gateFiles: GateFile[],
): Promise<number | undefined> {
  const { opts, governance } = parts;
  return measureStaticTokensForProvider(
    { providerId: opts.providerId, baseUrl: opts.baseUrl, modelId: modelIdOf(parts) },
    gateFiles, governance.workspacePrompt, { compress: governance.shouldCompress },
  );
}

/** The fallback static estimate when the runtime tokenizer is unavailable (dot 8.6 Muc 2). */
function estimateStaticOfAssembly(
  parts: HostParts, ctxFiles: GateContextFile[], sections: SkeletonSections,
): number {
  const { governance, runtime, loadout } = parts;
  const skeleton = runtime.skeletonRuntime.injector.gateEntries(sections);
  return tokensOfFiles(ctxFiles) + tokensOfFiles(skeleton) + tokensOfFiles(runtime.engineFiles)
    + estimateTokenCount(governance.workspacePrompt) + loadout.loadout.schemaTokens
    + estimateTokenCount(governance.tierPersona ?? '') + SDK_BASE_PROMPT_RESERVE;
}

/** Measure the static assembly and run the budget gate of ONE host. */
export async function resolveHostGate(parts: HostParts): Promise<HostGate> {
  const { governance, runtime, opts } = parts;
  const ctxFiles = gateContextFiles(parts);
  const skeletonBudget = resolveSkeletonBudget(parts, ctxFiles);
  const sections = await resolveHostSkeletonSections(
    runtime.skeletonRuntime, opts.workspaceRoot, skeletonBudget, runtime.engineCtx, governance.budget.nCtx,
  );
  const gateFiles = assembledGateFiles(parts, ctxFiles, sections);
  const runtimeStaticCount = await measureAssembly(parts, gateFiles);
  // dot 8.6 Muc 2: the compaction settings subtract the REAL static (or the best fallback estimate).
  governance.compactionStaticTokens.value = runtimeStaticCount ?? estimateStaticOfAssembly(parts, ctxFiles, sections);
  logBudgetBreakdown(parts, ctxFiles, sections, runtimeStaticCount);
  const gate = runGate(parts, gateFiles, runtimeStaticCount);
  runtime.skeletonRuntime.injector.telemetry(sections, gate);
  const tierSmall = governance.tier === 'small';
  return {
    gateFiles, runtimeStaticCount, gate, sections,
    finalCompress: gate.shouldCompress,
    tierSmall,
    steeringBudget: resolveSteeringBudget(gate, tierSmall),
  };
}

/** The model id of ONE host (the resolved model, else the configured one). */
function modelIdOf(parts: HostParts): string {
  return (parts.model as { id?: string } | undefined)?.id ?? parts.opts.configuredModelId ?? '';
}
