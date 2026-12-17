/** Session-host resource & tool assembly helpers (DEFECT-LIVE-01/02 + dot 8.6/8.7.1). */
import { usableTokensOf, type ContextBudget } from '../../pi-agent/models/ContextBudget';
import { scopedSteering } from '../../pi-agent/scoped-steering.js';
import { getPiExtensionEntries } from '../pi-extension-runtime.js';
import { buildSkeletonSections, emptySkeletonSections, type SkeletonRuntime } from '../skeleton/skeleton-wiring.js';
import type { SkeletonSections } from '../skeleton/skeleton-types.js';
import { applyCompressedAgentsFiles, applyScopedSkills, failOpenOverride } from './overrides.js';
import { capBaseAgentsFiles, computeMaxBaseAgentsTokens } from './agents-files-cap.js';
import { applyStaticFilesCeiling } from './static-files-ceiling.js';
import { isCompactCoordinatorHost } from './coordinator-compact-policy.js';
import { capCoordinatorProjectContext, coordinatorContextPathChars, coordinatorProjectContextTokenBudget } from './small-tier-coordinator-context.js';
import { applyEngineContextFilesOverride, type EngineSessionContext, type EngineVirtualContextFile } from './engine-context.js';
import { preflightProjectContext, sliceToSecurityLines } from './worker-context-preflight.js';
import { LEAF_WORKER_PREAMBLE } from '../peer/leaf-worker-prompt.js';
import { COORDINATOR_16K_PREAMBLE, isSmallTierCoordinator } from '../peer/small-tier-coordinator-prompt.js';
import type { JudgeModels } from '../economizer/judge-runner.js';
import type { EngineSessionPin, SessionHostOptions } from './types.js';
import type { ToolLockState } from './session-tool-lock.js';
import type { CoordinatorGateState } from './coordinator-tool-gate.js';
import { hostExtensionFactories } from './host-loader-extensions.js';

type PiCoding = typeof import('@earendil-works/pi-coding-agent');

import { isEnginePinActive } from './host-engine-pin.js';
export { isEnginePinActive } from './host-engine-pin.js';
export { buildHostCustomTools } from './host-custom-tools.js';
export type { HostCustomToolsParams } from './host-custom-tools.js';

/** DEFECT-LIVE-02: suppress heavy third-party Pi extensions on small tier or pinned engine. */
export function shouldSuppressHeavyExtensions(tierSmall: boolean, pin: EngineSessionPin | undefined): boolean {
  return tierSmall || isEnginePinActive(pin);
}

/** DEFECT-LIVE-01: skip legacy skeleton when engine RepoMap is already pinned and non-empty. */
export async function resolveHostSkeletonSections(
  skeletonRuntime: SkeletonRuntime, workspaceRoot: string, staticBudget: number,
  engineCtx: EngineSessionContext, nCtx?: number,
): Promise<SkeletonSections> {
  // non-positive budget: "no skeleton" WITHOUT consulting the provider (<=16K workers).
  if (staticBudget <= 0) {
    return emptySkeletonSections();
  }
  if (engineCtx.pin && engineCtx.contextFiles.length > 0) {
    return emptySkeletonSections();
  }
  // SA4E-454 1D-4a: pass the REAL window so the provider can apply the hard cap.
  return buildSkeletonSections(skeletonRuntime, workspaceRoot, staticBudget, [], nCtx);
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
  /** The pi-ai models collection — the judge runs on the session's own provider. */
  judgeModels?: JudgeModels;
  /** The model the judge uses for its one-shot verdict. */
  judgeModel?: { id: string; cost?: { input: number; output: number; cacheRead: number; cacheWrite: number } };
  /** SA4E-454 1B-D: shared synthesis-lock + coordinator-gate state (nCtx>16K hooks). */
  toolLockState?: ToolLockState;
  coordinatorGateState?: CoordinatorGateState;
  /** SA4E-454 dot 8.5 Muc 2: the digest LLM of the DEEP compaction (session_before_compact). */
  deepCompactionLlm?: unknown;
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

/**
 * The custom PREAMBLE of this host (the Pi SDK drops the `tools` / `rules` /
 * `docs` sections when a custom preamble is set).
 *
 * SA4E-445 Z1: a small-tier peer worker gets `LEAF_WORKER_PREAMBLE`.
 * SA4E-445 Vòng 6 (Trụ cột 3): the small-tier COORDINATOR gets
 * `COORDINATOR_16K_PREAMBLE` (the 16K coordinator paid 4.083 chars for the
 * SDK default sections it never reads).
 */
function hostPreamble(p: HostResourceLoaderParams): string | undefined {
  if (p.opts.isPeerWorker === true && p.tierSmall) return LEAF_WORKER_PREAMBLE;
  if (isSmallTierCoordinator(p.opts, p.tierSmall)) return COORDINATOR_16K_PREAMBLE;
  if (isCompactCoordinatorHost(p.opts)) return COORDINATOR_16K_PREAMBLE; // dot 8.7.1: the 17,664 coordinator drops the SDK default preamble
  return undefined;
}

/** Builds DefaultResourceLoader with clean extension isolation on small/pinned sessions. */
export function buildHostResourceLoader(piCoding: PiCoding, p: HostResourceLoaderParams): unknown {
  if (p.opts.resourceLoader) return p.opts.resourceLoader;
  // dot 8.7.1: the compact coordinator suppresses heavy extensions + templates/themes.
  const compactCoordinator = isCompactCoordinatorHost(p.opts);
  const suppressHeavy = shouldSuppressHeavyExtensions(p.tierSmall, p.engineCtx.pin) || compactCoordinator;
  const preamble = hostPreamble(p);
  return new piCoding.DefaultResourceLoader({
    cwd: p.opts.workspaceRoot,
    agentDir: p.agentDir,
    settingsManager: p.settingsManager as never,
    additionalExtensionPaths: suppressHeavy ? [] : getPiExtensionEntries(p.opts.workspaceRoot),
    ...(suppressHeavy ? { noExtensions: true } : {}),
    ...(p.tierSmall || compactCoordinator ? { noPromptTemplates: true, noThemes: true } : {}),
    ...(preamble ? { systemPrompt: preamble } : {}),
    appendSystemPrompt: [p.workspacePrompt],
    extensionFactories: hostExtensionFactories(p, preamble) as never[],
    ...(buildLoaderOverrides(p) as Record<string, unknown>),
  });
}

/** The skeleton injection under the dot 8.6 Muc 2 static-files ceiling (identity passthrough keeps the DEFECT-LIVE-08 `out === base` chain). */
function injectSkeletonUnderCeiling<T extends { path: string; content: string }>(
  capped: { agentsFiles: T[] }, p: HostResourceLoaderParams,
): { agentsFiles: T[] } {
  const [files, sections] = applyStaticFilesCeiling(capped.agentsFiles, {
    isPeerWorker: p.opts.isPeerWorker, nCtx: p.budget.nCtx, usable: usableTokensOf(p.budget),
    workspacePrompt: p.workspacePrompt, toolSchemaTokens: p.toolSchemaTokens, sections: p.sections,
  });
  const unchanged = files === capped.agentsFiles && sections === p.sections;
  return p.skeletonRuntime.injector.agentsFileOverride(sections, p.finalCompress)(
    unchanged ? capped : { agentsFiles: files },
  );
}

/** Composes project agentsFiles (small-tier/drop-steering cap) + skeleton + engine files. */
export function composeAgentsFiles<T extends { path: string; content: string }>(
  base: { agentsFiles: T[] },
  p: HostResourceLoaderParams,
): { agentsFiles: T[] } {
  // SA4E-445: workers get the security-lines slice on the REAL prompt path.
  const sliced = p.opts.isPeerWorker ? { agentsFiles: sliceToSecurityLines(base.agentsFiles) } : base;
  const capped = applyBaseAgentsCap(applyCompressedAgentsFiles(sliced, p.finalCompress), p);
  // SA4E-445 Vòng 6 (Trụ cột 3): the 16K coordinator ALSO caps its project_context.
  const coordinatorCapped = applyCoordinatorProjectContextCap(capped, p);
  const withSkeleton = injectSkeletonUnderCeiling(coordinatorCapped, p);
  const final = applyEngineContextFilesOverride(p.engineFiles, p.finalCompress)(withSkeleton);
  const paths = new Set(base.agentsFiles.map((f) => f.path));
  const ctx = { nCtx: p.budget.nCtx, workspacePrompt: p.workspacePrompt, toolSchemaTokens: p.toolSchemaTokens ?? 0, staticBudget: p.budget.staticBudget };
  const guarded = preflightProjectContext(final.agentsFiles, paths, ctx); // 85% n_ctx guard
  return guarded === final.agentsFiles ? final : { agentsFiles: guarded };
}

/** SA4E-445 Vòng 6: the 16K coordinator's static sections stay <= 3.000 chars; a peer worker / a bigger window keeps the base path BYTE-FOR-BYTE. */
function applyCoordinatorProjectContextCap<T extends { path: string; content: string }>(
  input: { agentsFiles: T[] },
  p: HostResourceLoaderParams,
): { agentsFiles: T[] } {
  if (!isSmallTierCoordinator(p.opts, p.tierSmall)) return input;
  const budget = coordinatorProjectContextTokenBudget({
    preambleChars: (hostPreamble(p) ?? '').length,
    promptChars: p.workspacePrompt.length,
    cwdChars: p.opts.workspaceRoot.replace(/\\/g, '/').length + 13,
    projectPathChars: coordinatorContextPathChars(input.agentsFiles),
  });
  const next = capCoordinatorProjectContext(input.agentsFiles, budget);
  return next === input.agentsFiles ? input : { agentsFiles: next };
}

function applyBaseAgentsCap<T extends { path: string; content: string }>(
  input: { agentsFiles: T[] },
  p: HostResourceLoaderParams,
): { agentsFiles: T[] } {
  // SA4E-454 dot 8.4: cap at EVERY tier (proportional 12% of usable, [1K, 8K]) — no small-tier cliff.
  const maxTokens = computeMaxBaseAgentsTokens({
    staticBudget: p.budget.staticBudget,
    engineFiles: p.engineFiles,
    toolSchemaTokens: p.toolSchemaTokens ?? 0,
    workspacePrompt: p.workspacePrompt,
    tierSmall: p.tierSmall, usable: usableTokensOf(p.budget),
  });
  const next = capBaseAgentsFiles(input.agentsFiles, maxTokens);
  return next === input.agentsFiles ? input : { agentsFiles: next };
}

