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
import { getAutoDelegateMode, type AutoDelegateMode } from '../../config/harness-settings.js';
import { markTurnAutoDelegated } from '../peer/direct-checker-runtime.js';
import { autoDelegateLargeTask, type AutoDelegateResult } from '../peer/auto-delegate.js';
import { noteCoordinatorLanguage } from '../peer/coordinator-language.js';
import { decideStrategy, shouldAskStrategy } from '../peer/strategy-decider.js';
import type { DelegationMode } from '../peer/delegation-spawn.js';
import { describeWorkspaceShape } from './adapter-workspace-shape.js';

/** SA4E-454: per-tab accessMode from the latest StrategyDecider decision (default 'write'). */
const turnAccessModes = new Map<string, 'read-only' | 'write'>();

/** Read the resolved accessMode for a tab's current turn (fail-open 'write'). */
export function getTurnAccessMode(tabId: string): 'read-only' | 'write' {
  return turnAccessModes.get(tabId) ?? 'write';
}

/** Record the accessMode for a tab's current turn (also reset at turn start). */
export function setTurnAccessMode(tabId: string, mode: 'read-only' | 'write'): void {
  turnAccessModes.set(tabId, mode);
}

/** The explicit context of the auto-delegation guardrails. */
export interface AutoDelegateCtx {
  mcpBridge: McpBridge;
  llmProvider?: LlmProvider;
  workspaceRoot: string;
  getDetectedContextWindow(): number | undefined;
  autoDelegatedTabs: Set<string>;
  emitPlan(text: string): void;
  onEvent(msg: ChatExtToWebviewMessage): void;
  /** SA4E-454: the turn's abort signal — a user Stop cancels the decider's retry backoff. */
  abortSignal?: AbortSignal;
  /** SA4E-454: full conversation history for the current tab (for strategyRouter). */
  history?: ReadonlyArray<{ role: string; content: string }>;
}

/** The delegation plan of ONE turn (roles + mode + scopes). */
interface DelegationPlan {
  roles?: string[];
  mode: DelegationMode;
  scopes: string[];
  reason: string;
  accessMode?: 'read-only' | 'write';
}

/**
 * The physical guardrails (real session, once per turn, non-trivial message).
 * The model (same provider) picks DIRECT or DELEGATE; fail-open on error.
 *
 * SA4E-454: the `autoDelegateMode` (the user setting) and the raw task are
 * forwarded — the mode lifts the 16384 cliff, the task feeds the deterministic
 * intent gate above the small tier.
 */
function shouldDelegate(ctx: AutoDelegateCtx, tabId: string, chatInput: string, nCtx: number | undefined, autoDelegateMode: AutoDelegateMode): boolean {
  return shouldAskStrategy({
    isRealSession: true,
    nCtx,
    smallTierThreshold: SMALL_CONTEXT_WINDOW_THRESHOLD,
    alreadyDelegated: ctx.autoDelegatedTabs.has(tabId),
    taskLength: chatInput.trim().length,
    autoDelegateMode,
  });
}

/** Ask the model for the delegation strategy (fail-open → direct). */
async function planDelegation(ctx: AutoDelegateCtx, provider: LlmProvider, chatInput: string, tabId: string): Promise<DelegationPlan | undefined> {
  const workspaceShape = describeWorkspaceShape(ctx.workspaceRoot);
  // SA4E-454: surface the Working bar + Stop button WHILE the decider runs — it
  // retries a transient provider error (429 / DEGRADED) for up to minutes and
  // used to do so silently (live `84d8ef4a`: 10 min of invisible retrying).
  const working = (label: string) => ctx.onEvent({ type: 'chat:workingStatus', working: true, label, tabId } as ChatExtToWebviewMessage);
  working('⏳ Planning delegation…');
  // SA4E-454: the McpBridge IS the WorkerFindingsKbPort (same callTool shape)
  // and the tabId is the lesson source — routing lessons reach the REAL KB.
  const decision = await decideStrategy(provider, chatInput, workspaceShape, {
    signal: ctx.abortSignal,
    onProgress: working,
    history: ctx.history,
    kb: ctx.mcpBridge,
    source: tabId,
    workspaceRoot: ctx.workspaceRoot,
  });
  // Record accessMode for the main session too (even when strategy === 'direct').
  setTurnAccessMode(tabId, decision.accessMode ?? 'write');
  if (decision.strategy === 'direct') return undefined;
  return {
    roles: decision.roles.length > 0 ? decision.roles : undefined,
    mode: decision.mode,
    scopes: decision.scopes,
    reason: decision.reason,
    accessMode: decision.accessMode,
  };
}

/** Spawn the workers (the ASCII plan is emitted BEFORE the spawn). */
async function runDelegation(ctx: AutoDelegateCtx, tabId: string, chatInput: string, plan: DelegationPlan, nCtx: number | undefined): Promise<AutoDelegateResult | undefined> {
  // SA4E-454: pass a resolved task context to the worker so it knows what
  // legal / logical constraints apply (e.g. "200 LOC/file" rule, lint
  // exclusions, coverage gaps).  The reason comes from the decider; if it
  // is non‑empty we append it as a resolved‑task snippet so the worker can
  // obey project‑wide rules without guessing.
  const workerTask = plan.reason.trim()
    ? `${chatInput}\n\n[Resolved task context: ${plan.reason.trim()}]`
    : chatInput;
  // SA4E-454 Part 1: pass accessMode to worker so its loadout respects read-only
  return autoDelegateLargeTask(tabId, workerTask, plan.roles, plan.mode, plan.scopes, {
    onPlan: (t) => ctx.emitPlan(t),
    // SA4E-454 m3 Bug #3: every progress label becomes a working-status line;
    // the final tally ("✅ …") is ALSO a persistent status block via onPlan.
    onProgress: (label) => {
      ctx.onEvent({
        type: 'chat:workingStatus', working: true, label, tabId,
      } as ChatExtToWebviewMessage);
      if (label.startsWith('✅')) ctx.emitPlan(label);
    },
  }, {
    mcpBridge: ctx.mcpBridge,
    nCtx,
    accessMode: plan.accessMode,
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

/** Run the delegation (the plan → the workers → the status notice). */
async function executeDelegation(ctx: AutoDelegateCtx, tabId: string, chatInput: string, nCtx: number | undefined): Promise<string | undefined> {
  const provider = ctx.llmProvider;
  if (!provider) return undefined;
  const plan = await planDelegation(ctx, provider, chatInput, tabId);
  if (!plan) return undefined;
  const result = await runDelegation(ctx, tabId, chatInput, plan, nCtx);
  if (result) emitDelegationStatus(ctx, tabId, plan, result);
  return result?.summary;
}

/**
 * Auto-delegate a large task to headless workers on the small tier.
 * Model-agnostic: does not depend on the model calling peer_spawn_parallel.
 * Fires at most once per user turn; fails open (returns undefined).
 */
export async function maybeAutoDelegate(ctx: AutoDelegateCtx, tabId: string, chatInput: string): Promise<string | undefined> {
  try {
    setTurnAccessMode(tabId, 'write');
    // SA4E-445 Vòng 2.5: the ORIGINAL USER REQUEST is known HERE ⇒ the report
    // language of this coordinator is noted before any delegation happens (the
    // summary is built later, in the background path).
    noteCoordinatorLanguage(tabId, chatInput);
    // Only in a real session (tests use a plain object bridge).
    if (!(ctx.mcpBridge instanceof McpBridge)) return undefined;
    const nCtx = ctx.getDetectedContextWindow();
    // SA4E-454: the mode is read ONCE per turn (never inside a loop) and it
    // fails open to `auto` outside the VS Code host.
    const autoDelegateMode = getAutoDelegateMode();
    if (!shouldDelegate(ctx, tabId, chatInput, nCtx, autoDelegateMode)) return undefined;
    ctx.autoDelegatedTabs.add(tabId);
    // SA4E-454 M2 (H2): the Direct-Mode Checker skips a turn whose answer
    // synthesizes the VERIFIED findings of the delegated workers.
    markTurnAutoDelegated(tabId);
    return await executeDelegation(ctx, tabId, chatInput, nCtx);
  } catch {
    return undefined; // fail-open — never block the turn
  }
}
