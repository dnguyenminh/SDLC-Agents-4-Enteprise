/**
 * SA4E-445 PHẦN 9 — the BUDGET GATE of ONE session host.
 *
 * (Split out of create-host.ts — one concern per file, the repo standard keeps
 * every file inside 200 lines and every function inside 20.)
 *
 * THE GATE MEASURES THE SAME CONTEXT THE HOST SENDS:
 *   the base agents files (AGENTS.md family) are compressed + capped BEFORE
 *   the measurement, exactly like `composeAgentsFiles` does on the real path
 *   (SA4E-445 UAT 23:00 — the gate measured the RAW files and falsely
 *   throttled the coordinator).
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
import type { ContextBudget } from '../../pi-agent/models/ContextBudget';
import type { SessionGateResult } from '../../pi-agent/session-budget-gate.js';
import type { SkeletonSections } from '../skeleton/skeleton-types.js';
import type { HostParts } from './create-host-context.js';

/**
 * SA4E-445: peer workers carry the same 16K window as the coordinator but must
 * also fit tool schemas + the spawn brief, so their skeleton share is scaled to
 * 30% of the static budget (~2.7K tokens of compact file map instead of ~8.1K).
 */
export const WORKER_SKELETON_BUDGET_RATIO = 0.30;

/**
 * SA4E-445 (UAT 02:50): small-window hosts (<=16K) cannot afford a skeleton —
 * it measured ~2.7K and DOMINATED the static, pushing the request past the
 * real 8960 window. Workers on 32K+ keep the 30% map; the coordinator keeps
 * the full share.
 */
export const WORKER_SKELETON_MAX_WINDOW = 16384;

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

/** True when this host navigates WITHOUT a skeleton (a worker on a small window). */
function isWorkerLean(parts: HostParts): boolean {
  return parts.opts.isVerifier === true || parts.governance.budget.nCtx <= WORKER_SKELETON_MAX_WINDOW;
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
    tierSmall: governance.tier === 'small',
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

/**
 * The static budget the skeleton may spend.
 *
 * SA4E-445: allocate the static budget so skeleton + ctxFiles + engine +
 * wsPrompt + toolSchema <= staticBudget. The coordinator's skeleton used to be
 * the FULL staticBudget (8236) which, with the full ctxFiles (7253), overflowed.
 */
export function resolveSkeletonBudget(parts: HostParts, gateCtxFiles: ReadonlyArray<{ content: string }>): number {
  const { governance, runtime, loadout, opts } = parts;
  if (isWorkerLean(parts)) return 0;
  if (opts.isPeerWorker) return Math.floor(governance.budget.staticBudget * WORKER_SKELETON_BUDGET_RATIO);
  const reserved = tokensOfFiles(gateCtxFiles) + tokensOfFiles(runtime.engineFiles)
    + estimateTokenCount(governance.workspacePrompt) + loadout.loadout.schemaTokens
    + estimateTokenCount(governance.tierPersona ?? '') + SDK_BASE_PROMPT_RESERVE + 500;
  return Math.max(0, governance.budget.staticBudget - reserved);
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
    const skelEntries = runtime.skeletonRuntime.injector.gateEntries(sections);
    debugLog(
      `[PiSessionHost] budget for ${opts.activeAgentId ?? '?'} (worker=${!!opts.isPeerWorker}): ` +
      `runtimeStatic=${runtimeStaticCount ?? 'n/a'}, toolSchema=${loadout.loadout.schemaTokens}, ` +
      `staticBudget=${governance.budget.staticBudget}, persona=${(governance.tierPersona ?? '').length}ch | ` +
      `parts: ctxFiles=${tokensOfFiles(ctxFiles)}, skeleton=${tokensOfFiles(skelEntries)}, engine=${tokensOfFiles(runtime.engineFiles)}, ` +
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
