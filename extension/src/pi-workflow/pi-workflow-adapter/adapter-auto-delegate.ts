/**
 * SA4E-445 — auto-delegation of a large task to headless workers (small tier).
 *
 * Model-agnostic: does not depend on the model calling peer_spawn_parallel.
 * Fires at most once per user turn; fails open (returns undefined).
 *
 * Split out of ./adapter-session-turns.ts so the adapter class stays inside
 * the repo standard (200 lines/file, 20 logical SLOC/function).
 */
import type { ChatExtToWebviewMessage } from '../../chat-panel/message-protocol';
import type { LlmProvider } from '../../mcp/llm-provider';
import { McpBridge } from '../../mcp/mcp-bridge.js';
import { SMALL_CONTEXT_WINDOW_THRESHOLD } from '../../pi-agent/model-router.js';
import { autoDelegateLargeTask, type AutoDelegateResult } from '../peer/auto-delegate.js';
import { noteCoordinatorLanguage } from '../peer/coordinator-language.js';
import { decideStrategy, shouldAskStrategy } from '../peer/strategy-decider.js';
import type { DelegationMode } from '../peer/delegation-spawn.js';
import { describeWorkspaceShape } from './adapter-workspace-shape.js';

/** The explicit context of the auto-delegation guardrails. */
export interface AutoDelegateCtx {
  mcpBridge: McpBridge;
  llmProvider?: LlmProvider;
  workspaceRoot: string;
  getDetectedContextWindow(): number | undefined;
  autoDelegatedTabs: Set<string>;
  emitPlan(text: string): void;
  onEvent(msg: ChatExtToWebviewMessage): void;
}

/** The delegation plan of ONE turn (roles + mode + scopes). */
interface DelegationPlan {
  roles?: string[];
  mode: DelegationMode;
  scopes: string[];
  reason: string;
}

/**
 * The physical guardrails (small tier, once per turn, non-trivial message).
 * The model (same provider) picks DIRECT or DELEGATE; fail-open on error.
 */
function shouldDelegate(ctx: AutoDelegateCtx, tabId: string, chatInput: string, nCtx: number | undefined): boolean {
  return shouldAskStrategy({
    isRealSession: true,
    nCtx,
    smallTierThreshold: SMALL_CONTEXT_WINDOW_THRESHOLD,
    alreadyDelegated: ctx.autoDelegatedTabs.has(tabId),
    taskLength: chatInput.trim().length,
  });
}

/** Ask the model for the delegation strategy (fail-open → direct). */
async function planDelegation(ctx: AutoDelegateCtx, provider: LlmProvider, chatInput: string): Promise<DelegationPlan | undefined> {
  const workspaceShape = describeWorkspaceShape(ctx.workspaceRoot);
  const decision = await decideStrategy(provider, chatInput, workspaceShape);
  if (decision.strategy === 'direct') return undefined;
  return {
    roles: decision.roles.length > 0 ? decision.roles : undefined,
    mode: decision.mode,
    scopes: decision.scopes,
    reason: decision.reason,
  };
}

/** Spawn the workers (the ASCII plan is emitted BEFORE the spawn). */
async function runDelegation(ctx: AutoDelegateCtx, tabId: string, chatInput: string, plan: DelegationPlan, nCtx: number | undefined): Promise<AutoDelegateResult | undefined> {
  return autoDelegateLargeTask(tabId, chatInput, plan.roles, plan.mode, plan.scopes, { onPlan: (t) => ctx.emitPlan(t) }, {
    mcpBridge: ctx.mcpBridge,
    nCtx,
  });
}

/** Emit the working-status notice for the delegated workers. */
function emitDelegationStatus(ctx: AutoDelegateCtx, tabId: string, plan: DelegationPlan, result: AutoDelegateResult): void {
  if (result.workerCount > 0) {
    ctx.onEvent({
      type: 'chat:workingStatus',
      working: true,
      label: `⚡ Auto-delegated to ${result.workerCount} worker(s) — ${plan.reason} — synthesizing…`,
      tabId,
    } as ChatExtToWebviewMessage);
    return;
  }
  if (/background/i.test(result.summary)) {
    ctx.onEvent({
      type: 'chat:workingStatus',
      working: true,
      label: `⚡ Delegated to workers (background) — ${plan.reason} — findings arrive shortly.`,
      tabId,
    } as ChatExtToWebviewMessage);
  }
}

/**
 * Auto-delegate a large task to headless workers on the small tier.
 * Model-agnostic: does not depend on the model calling peer_spawn_parallel.
 * Fires at most once per user turn; fails open (returns undefined).
 */
export async function maybeAutoDelegate(ctx: AutoDelegateCtx, tabId: string, chatInput: string): Promise<string | undefined> {
  try {
    // SA4E-445 Vòng 2.5: the ORIGINAL USER REQUEST is known HERE ⇒ the report
    // language of this coordinator is noted before any delegation happens (the
    // summary is built later, in the background path).
    noteCoordinatorLanguage(tabId, chatInput);
    // Only in a real session (tests use a plain object bridge).
    if (!(ctx.mcpBridge instanceof McpBridge)) return undefined;
    const nCtx = ctx.getDetectedContextWindow();
    if (!shouldDelegate(ctx, tabId, chatInput, nCtx)) return undefined;
    ctx.autoDelegatedTabs.add(tabId);
    const provider = ctx.llmProvider;
    if (!provider) return undefined;
    const plan = await planDelegation(ctx, provider, chatInput);
    if (!plan) return undefined;
    const result = await runDelegation(ctx, tabId, chatInput, plan, nCtx);
    if (result) emitDelegationStatus(ctx, tabId, plan, result);
    return result?.summary;
  } catch {
    return undefined; // fail-open — never block the turn
  }
}
