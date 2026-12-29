/** Extension-factory assembly for the session resource loader. */
import {
  createSessionEvictionExtension, memSafeThresholdTokens, resolveEffectiveHistoryBudget,
} from './session-eviction-hook.js';
import { createToolFeedbackExtension } from './tool-feedback-extension.js';
import { getAgentRuns } from '../peer/agent-runs.js';
import { DEFAULT_TOOL_CALL_BUDGET, estimateStringTokens } from './dynamic-tool-budget.js';
import { createSmallContextPayloadExtension } from './payload-max-tokens-floor.js';
import { deepCompactionExtension } from './deep-compaction-extension.js';
import { createCostLedgerExtension } from '../economizer/cost-ledger-extension.js';
import { createLoopJudgeExtension } from '../economizer/loop-judge-extension.js';
import { createManualExtension } from '../economizer/manual-extension.js';
import { CONTEXT_TIER_16K, withinWindowTier } from './window-scaling-policy.js';
import { createToolEvidenceExtension } from '../economizer/tool-evidence-extension.js';
import { createJudgeRunner, safeJudgeRunner } from '../economizer/judge-runner.js';
import { createToolLockExtension } from './session-tool-lock.js';
import { createCoordinatorGateExtension } from './coordinator-tool-gate.js';
import { createDeclarativeLoopExtension } from './declarative-loop-extension.js';
import { debugLog } from '../../debug-logger.js';
import type { HostResourceLoaderParams } from './host-resources.js';

function buildEconomizerExtensions(p: HostResourceLoaderParams): unknown[] {
  const workspaceRoot = p.opts.workspaceRoot, sessionId = p.opts.tabId || 'session';
  const role = p.opts.role || 'unknown';
  const judgeRunner = safeJudgeRunner(createJudgeRunner(p.judgeModels, p.judgeModel as never));
  return [
    createCostLedgerExtension({ workspaceRoot, sessionId, role }),
    createLoopJudgeExtension({ workspaceRoot, sessionId, role, judgeRunner, maxTurns: DEFAULT_TOOL_CALL_BUDGET }),
    createManualExtension({ workspaceRoot, role }), createToolEvidenceExtension({ workspaceRoot, role }),
  ];
}

/**
 * The static-prefix estimate of ANY host (dot 8.6 Muc 2): the prompt (preamble
 * + workspace) + the tool schemas + the skeleton entries. The workers used it
 * first (vá 4); the coordinator now needs it too — its compaction settings
 * must subtract the static bulk to keep recent tokens small. AGENTS.md is not
 * measurable here; the budget gate's measured count overrides it later.
 */
function estimatedStaticTokensOf(p: HostResourceLoaderParams, preamble?: string): number {
  const skeleton = (() => {
    try { return p.skeletonRuntime.injector.gateEntries(p.sections).reduce((s, f) => s + estimateStringTokens(f.content), 0); }
    catch { return 0; }
  })();
  return estimateStringTokens(`${preamble ?? ''}\n${p.workspacePrompt}`) + (p.toolSchemaTokens ?? 0) + skeleton;
}

function payloadExtensions(p: HostResourceLoaderParams): unknown[] {
  // SA4E-454 dot 8.4.1 Muc 1: registered at EVERY window — the floor guard is
  // a no-op unless max_tokens was squeezed < 1024 (the >32K cliff hid the
  // squeeze on hosts whose registry window disagreed with the real n_ctx).
  return [createSmallContextPayloadExtension({
    contextWindow: p.budget.nCtx,
    modelMaxTokens: p.modelMaxTokens ?? Math.max(p.budget.reserveOutput, Math.floor(p.budget.nCtx * 0.25)),
  })];
}

/**
 * The tool-feedback extension of the session.
 *
 * SA4E-445 vá 4: the dynamic `mem_search` compaction needs the threshold of
 * the tier — the payload gives way ONLY when the chat + the payload cross it.
 */
function toolFeedbackExtension(p: HostResourceLoaderParams, safeThresholdTokens: number): unknown {
  return createToolFeedbackExtension({
    workspaceRoot: p.opts.workspaceRoot, isWorker: p.opts.isPeerWorker === true,
    assignedScope: p.opts.isPeerWorker ? getAgentRuns().getByTab(p.opts.tabId ?? '')?.scope : undefined,
    // SA4E-445 Vòng 2.5: the tab id is the temp-KB key of the offloaded
    // `mem_search` payload (the evidence survives the compaction).
    sessionId: p.opts.tabId,
    safeThresholdTokens,
  });
}

/** The gate/lock extensions (SA4E-454 1B-D) of the loader. */
function lockGateExtensions(p: HostResourceLoaderParams): unknown[] {
  return [
    ...(p.toolLockState ? [createToolLockExtension(p.toolLockState)] : []),
    ...(p.coordinatorGateState ? [createCoordinatorGateExtension(p.coordinatorGateState)] : []),
  ];
}

/** The DEEP compaction factory (dot 8.5 Muc 2) — every window ABOVE the 16K tier. */
function deepCompactionFactories(p: HostResourceLoaderParams, preamble?: string): unknown[] {
  if (withinWindowTier(p.budget.nCtx, CONTEXT_TIER_16K)) return [];
  return [deepCompactionExtension({
    nCtx: p.budget.nCtx, llm: p.deepCompactionLlm as never,
    estimatedStaticTokens: estimatedStaticTokensOf(p, preamble),
    // SA4E-445 FIX #8: pass original user goal and role for compaction anchoring
    originalUserGoal: p.opts.chatInput, // the current user input that started the turn
    role: p.opts.role,
    workspaceRoot: p.opts.workspaceRoot,
  })];
}

function declarativeLoopExtensions(p: HostResourceLoaderParams): unknown[] {
  const checks = p.opts.checks ?? [];
  const hasEpisodicTarget = Boolean(p.opts.workspaceRoot && p.opts.tabId);
  if (checks.length === 0 && !hasEpisodicTarget) return [];
  return [createDeclarativeLoopExtension({
    requiredChecks: checks,
    maxAdjustRetries: p.opts.maxLoopAdjustRetries,
    workspaceRoot: p.opts.workspaceRoot,
    sessionId: p.opts.tabId || 'session',
    onWorkingStatus: p.opts.onWorkingStatus,
    onLoopTelemetry: (event) => {
      debugLog(`[LoopTelemetry] role=${p.opts.role || 'unknown'} retry=${event.retry}/${event.maxRetries} elapsedMs=${event.elapsedMs} sources=${event.sources} episodic=${event.episodicEvents} done=${event.done} missing=${event.missing.join(',')}`);
      p.opts.onLoopTelemetry?.(event);
    },
  })];
}

export function hostExtensionFactories(p: HostResourceLoaderParams, leafPreamble?: string): unknown[] {
  const historyBudgetTokens = resolveEffectiveHistoryBudget(
    p.budget, p.opts.isPeerWorker, estimatedStaticTokensOf(p, leafPreamble),
  );
  const evictionOpts = {
    historyBudgetTokens, nCtx: p.budget.nCtx,
    sessionId: p.opts.tabId, workspaceRoot: p.opts.workspaceRoot,
  };
  return [
    ...(p.peerExtensionFactories as never[]),
    createSessionEvictionExtension(evictionOpts),
    toolFeedbackExtension(p, memSafeThresholdTokens(evictionOpts)),
    ...deepCompactionFactories(p, leafPreamble),
    ...lockGateExtensions(p),
    ...declarativeLoopExtensions(p),
    ...buildEconomizerExtensions(p), ...payloadExtensions(p),
  ];
}
