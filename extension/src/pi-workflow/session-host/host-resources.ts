/**
 * Session-host resource & tool assembly helpers (SA4E-411 DEFECT-LIVE-01/02):
 *  - Skips legacy skeleton extraction when engine RepoMap is pinned & active.
 *  - Suppresses heavy third-party Pi extensions on small tier (<=16K) or pinned engine.
 *  - Omits redundant legacy `read_method` custom tool when enginePin is active.
 */
import type { AgentTool } from '@earendil-works/pi-agent-core';
import type { ContextBudget } from '../../pi-agent/models/ContextBudget';
import { scopedSteering } from '../../pi-agent/scoped-steering.js';
import { getPiExtensionEntries } from '../pi-extension-runtime.js';
import { createWorkspaceInfoTool, toSessionToolDefinition } from '../workspace-info-tool.js';
import { buildSkeletonSections, emptySkeletonSections, type SkeletonRuntime } from '../skeleton/skeleton-wiring.js';
import type { SkeletonSections } from '../skeleton/skeleton-types.js';
import { createReadMethodTool } from '../skeleton/read-method-tool.js';
import { applyCompressedAgentsFiles, applyScopedSkills, failOpenOverride } from './overrides.js';
import { capBaseAgentsFiles, computeMaxBaseAgentsTokens } from './agents-files-cap.js';
import { applyEngineContextFilesOverride, type EngineSessionContext, type EngineVirtualContextFile } from './engine-context.js';
import { createSessionEvictionExtension, resolveEffectiveHistoryBudget } from './session-eviction-hook.js';
import { createSmallContextPayloadExtension, SMALL_PAYLOAD_CONTEXT_LIMIT } from './payload-max-tokens-floor.js';
import { buildSandboxExecTool, wrapWriteToolsWithStagedPatch } from './engine-safe-tools.js';
import type { EngineSessionPin, SessionHostOptions } from './types.js';

type PiCoding = typeof import('@earendil-works/pi-coding-agent');

/** True when enginePin is active (either durable run or pinned snapshot session). */
export function isEnginePinActive(pin: EngineSessionPin | undefined): boolean {
  return Boolean(pin?.runId || (pin?.sessionId && pin?.indexSnapshotId));
}

/** DEFECT-LIVE-02: suppress heavy third-party Pi extensions on small tier or pinned engine. */
export function shouldSuppressHeavyExtensions(tierSmall: boolean, pin: EngineSessionPin | undefined): boolean {
  return tierSmall || isEnginePinActive(pin);
}

/** DEFECT-LIVE-01: skip legacy skeleton when engine RepoMap is already pinned and non-empty. */
export async function resolveHostSkeletonSections(
  skeletonRuntime: SkeletonRuntime,
  workspaceRoot: string,
  staticBudget: number,
  engineCtx: EngineSessionContext,
): Promise<SkeletonSections> {
  if (engineCtx.pin && engineCtx.contextFiles.length > 0) {
    return emptySkeletonSections();
  }
  return buildSkeletonSections(skeletonRuntime, workspaceRoot, staticBudget, []);
}

export interface HostResourceLoaderParams {
  opts: SessionHostOptions;
  agentDir: string;
  settingsManager: unknown;
  workspacePrompt: string;
  budget: ContextBudget;
  steeringBudget: ContextBudget;
  tierSmall: boolean;
  finalCompress: boolean;
  peerExtensionFactories: unknown[];
  skeletonRuntime: SkeletonRuntime;
  sections: SkeletonSections;
  engineCtx: EngineSessionContext;
  engineFiles: readonly EngineVirtualContextFile[];
  /** Effective tool-schema tokens reserved inside staticBudget (DEFECT-LIVE-08). */
  toolSchemaTokens?: number;
  /** True when the budget gate escalated through drop-steering (DEFECT-LIVE-08). */
  dropSteeringEscalated?: boolean;
  /** Model output token ceiling for small-context payload floor (DEFECT-CHAT16K-08). */
  modelMaxTokens?: number;
}

function buildLoaderOverrides(p: HostResourceLoaderParams) {
  return {
    skillsOverride: <TSkill extends { name?: string }, TDiag>(base: { skills: TSkill[]; diagnostics: TDiag[] }) =>
      failOpenOverride(base, (b) => applyScopedSkills(b, p.opts.role), 'skillsOverride'),
    agentsFilesOverride: <TFile extends { path: string; content: string }>(base: { agentsFiles: TFile[] }) =>
      failOpenOverride(base, (b) => composeAgentsFiles(b, p), 'agentsFilesOverride'),
    appendSystemPromptOverride: (base: string[]) =>
      failOpenOverride(
        base,
        (b) => scopedSteering(b, p.opts.role, p.opts.phase, p.steeringBudget, { compress: p.finalCompress }),
        'appendSystemPromptOverride',
      ),
  };
}

/** Builds DefaultResourceLoader with clean extension isolation on small/pinned sessions. */
export function buildHostResourceLoader(piCoding: PiCoding, p: HostResourceLoaderParams): unknown {
  if (p.opts.resourceLoader) return p.opts.resourceLoader;
  const suppressHeavy = shouldSuppressHeavyExtensions(p.tierSmall, p.engineCtx.pin);
  return new piCoding.DefaultResourceLoader({
    cwd: p.opts.workspaceRoot,
    agentDir: p.agentDir,
    settingsManager: p.settingsManager as never,
    additionalExtensionPaths: suppressHeavy ? [] : getPiExtensionEntries(p.opts.workspaceRoot),
    ...(suppressHeavy ? { noExtensions: true } : {}),
    ...(p.tierSmall ? { noPromptTemplates: true, noThemes: true } : {}),
    appendSystemPrompt: [p.workspacePrompt],
    extensionFactories: [
      ...(p.peerExtensionFactories as never[]),
      createSessionEvictionExtension({
        historyBudgetTokens: resolveEffectiveHistoryBudget(p.budget),
        nCtx: p.budget.nCtx,
      }),
      ...(p.budget.nCtx <= SMALL_PAYLOAD_CONTEXT_LIMIT
        ? [createSmallContextPayloadExtension({
            contextWindow: p.budget.nCtx,
            modelMaxTokens: p.modelMaxTokens ?? Math.max(p.budget.reserveOutput, Math.floor(p.budget.nCtx * 0.25)),
          })]
        : []),
    ],
    ...(buildLoaderOverrides(p) as Record<string, unknown>),
  });
}

/** Composes project agentsFiles (with small-tier/drop-steering cap) + skeleton + untruncated engine files. */
export function composeAgentsFiles<T extends { path: string; content: string }>(
  base: { agentsFiles: T[] },
  p: HostResourceLoaderParams,
): { agentsFiles: T[] } {
  const compressed = applyCompressedAgentsFiles(base, p.finalCompress);
  const capped = applyBaseAgentsCap(compressed, p);
  const withSkeleton = p.skeletonRuntime.injector.agentsFileOverride(p.sections, p.finalCompress)(capped);
  return applyEngineContextFilesOverride(p.engineFiles, p.finalCompress)(withSkeleton);
}

function applyBaseAgentsCap<T extends { path: string; content: string }>(
  input: { agentsFiles: T[] },
  p: HostResourceLoaderParams,
): { agentsFiles: T[] } {
  if (!p.tierSmall && !p.dropSteeringEscalated) return input;
  const maxTokens = computeMaxBaseAgentsTokens({
    staticBudget: p.budget.staticBudget,
    engineFiles: p.engineFiles,
    toolSchemaTokens: p.toolSchemaTokens ?? 0,
    workspacePrompt: p.workspacePrompt,
    tierSmall: p.tierSmall,
  });
  const next = capBaseAgentsFiles(input.agentsFiles, maxTokens);
  return next === input.agentsFiles ? input : { agentsFiles: next };
}

export interface HostCustomToolsParams {
  opts: SessionHostOptions;
  skeletonRuntime: SkeletonRuntime;
  bridgeTools: AgentTool[];
  peerToolDefs: unknown[];
  getEnginePin: () => EngineSessionPin | undefined;
}

/** Assembles session customTools; omits legacy read_method & legacy mapProvider when enginePin is active. */
export function buildHostCustomTools(piCoding: PiCoding, p: HostCustomToolsParams): unknown[] {
  const engineActive = isEnginePinActive(p.getEnginePin());
  const readMethodTools = engineActive
    ? []
    : [toSessionToolDefinition(createReadMethodTool(p.opts.workspaceRoot, p.skeletonRuntime.locator, p.skeletonRuntime.checker))];
  return [
    toSessionToolDefinition(createWorkspaceInfoTool(p.opts.workspaceRoot, engineActive ? undefined : p.skeletonRuntime.mapProvider)),
    ...readMethodTools,
    ...p.bridgeTools.map((t) => ({
      ...toSessionToolDefinition(t as unknown as AgentTool),
      promptSnippet: undefined,
      promptGuidelines: undefined,
    })),
    ...p.peerToolDefs,
    ...wrapWriteToolsWithStagedPatch(piCoding, {
      workspaceRoot: p.opts.workspaceRoot,
      engineSessionConfig: p.opts.engineSessionConfig,
      getEnginePin: p.getEnginePin,
      patchApprovalGate: p.opts.patchApprovalGate,
    }),
    buildSandboxExecTool({ engineSessionConfig: p.opts.engineSessionConfig, getEnginePin: p.getEnginePin }),
  ];
}
