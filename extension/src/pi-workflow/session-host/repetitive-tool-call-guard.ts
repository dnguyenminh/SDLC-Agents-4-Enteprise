/**
 * RepetitiveToolCallGuard — circuit breaker for repetitive tool calls and batch boundaries.
 * Detects doom loops (failing calls, Ping-Pong cycles, repeated empty searches)
 * and dual-trigger checkpoints (dynamic tool budget OR 70% token headroom).
 *
 * SA4E-445 — the implementation is split by concern:
 *   repetitive-guard-state.ts   — the mutable state
 *   repetitive-guard-context.ts — the collaborators of one guard
 *   repetitive-guard-trip.ts    — the circuit breaker
 *   repetitive-guard-search.ts  — the empty-search streak
 *   repetitive-guard-events.ts  — the event handlers
 */
import type { SessionTurnHooks } from './turn-guards.js';
import { FailureClassTracker } from './failure-class-tracker.js';
import { ToolActivityDigest } from './turn-tool-digest.js';
import { observeCompactionEnd } from './repetitive-guard-observers.js';
import { loadLedger, type LedgerFile } from '../peer/evidence-ledger.js';
import { DEFAULT_BUDGET_POLICY } from '../../pi-agent/parametric-budget.js';
import { deriveExplorationCap } from './parametric-guards.js';
import {
  DEFAULT_TOKEN_HEADROOM_RATIO, MAX_TOTAL_TOOL_CALLS_PER_TURN, TOOL_BUDGET_REACHED_MESSAGE,
  type RepetitiveGuardOptions, extractUsableTokens, resolveDynamicToolBudget,
} from './dynamic-tool-budget.js';
import { createGuardState, type GuardState } from './repetitive-guard-state.js';
import { tripGuard } from './repetitive-guard-trip.js';
import {
  beginBatch, checkTokenHeadroom, observeMessageEnd, observeTextDelta, observeThinkingDelta, observeToolEnd, observeToolStart,
  onTurnAbort,
} from './repetitive-guard-events.js';
import { createLiveContextGauge } from './repetitive-guard-live-context.js';
import type { GuardContext } from './repetitive-guard-context.js';

export * from './repetitive-tool-call-detector.js';
export * from './dynamic-tool-budget.js';
export {
  REPETITIVE_TOOL_LOOP_MESSAGE, REPETITIVE_TOOL_FAILURE_MESSAGE,
} from './repetitive-guard-doom.js';
export { REPETITIVE_EMPTY_SEARCH_MESSAGE } from './repetitive-guard-search.js';

export interface RepetitiveToolCallGuard {
  observe(event: unknown): void;
  isTripped(): boolean;
  getTripMessage(): string | undefined;
  getTotalToolCalls?(): number;
  isDoomLoop?(): boolean;
  isBatchBudgetReached?(): boolean;
  getUsedTokens?(): number;
  /**
   * SA4E-445 FIX — the tokens THIS turn spent (tool args + results + prose),
   * without the tokens the turn started with. The worker loop carries it into
   * the next turn, so the 70% headroom is a budget of the WHOLE worker run
   * and not a budget that resets on every checkpoint.
   */
  getTurnUsedTokens?(): number;
  getContextUsageRatio?(): number;
  recordTokens?(tokens: number): void;
  /**
   * SA4E-445 S3 — begin a new batch within the SAME turn. Resets the per-batch
   * tool-call counter (batch continuation may explore further) but KEEPS the
   * cumulative token usage, so the 70% headroom is a turn-wide limit instead
   * of resetting on every batch prompt.
   */
  beginBatch?(): void;
  /**
   * SA4E-445 P3 — close every in-flight tool call and emit ONE synthetic
   * abort notice carrying the trip reason (0 dangling calls, the model +
   * coordinator learn WHY the turn died). Production caller:
   * `turn-pump-session.ts::handlePromptAbort` on every turn abort.
   */
  abortTurn?(reason?: string): void;
}

/**
 * The evidence ledger of the turn (the record of what the turn REALLY read).
 *
 * SA4E-445 reviewer fix #1 — the ledger is loaded when the turn RECORDS
 * evidence (every worker turn) or when it runs in EBV verify mode. Before the
 * fix it was loaded ONLY in verify mode, so a Round-1 worker never wrote one:
 * `filesFromLedger()` returned [] and `filesCovered` stayed 0 for the whole run
 * (the retry brief then re-read every file).
 */
function loadEvidenceLedger(options?: RepetitiveGuardOptions): LedgerFile | undefined {
  if (!options?.sessionId || !options.workspaceRoot) return undefined;
  if (options.recordEvidence !== true && options.ebvMode !== true) return undefined;
  return loadLedger(options.sessionId, options.workspaceRoot);
}

/**
 * The tool-call cap of the guard.
 *
 * Uses Poisson-derived `deriveExplorationCap(kStar)` when no explicit budget
 * hint is provided (even on coordinator tabs without `ctx.ledger`).
 */
function resolveGuardToolCallCap(options?: RepetitiveGuardOptions): number {
  const budget = options?.budget ?? (options?.usableTokens ? { usableTokens: options.usableTokens } : undefined);
  if (!budget) return deriveExplorationCap(DEFAULT_BUDGET_POLICY.defaultExplorationKStar).cap;
  return resolveDynamicToolBudget(budget);
}

/** The budget of the turn (the call cap + the token headroom). */
function resolveBudget(options?: RepetitiveGuardOptions): {
  maxCalls: number; usableBudget: number; headroomRatio: number;
} {
  return {
    maxCalls: options?.maxToolCalls ?? resolveGuardToolCallCap(options),
    usableBudget: options?.usableTokens ?? extractUsableTokens(options?.budget),
    headroomRatio: options?.tokenHeadroomRatio ?? DEFAULT_TOKEN_HEADROOM_RATIO,
  };
}

/** Dispatch one turn event to the matching handler. */
function observe(ctx: GuardContext, event: unknown): void {
  const s = ctx.state;
  if (s.tripped || !event || typeof event !== 'object') return;
  const e = event as Record<string, unknown>;
  if (e.type === 'tool_execution_start') { observeToolStart(ctx, e); return; }
  if (e.type === 'tool_execution_end') { observeToolEnd(ctx, e); return; }
  // SA4E-445 JJ2 FIX: the calibration hook — without this branch the
  // message_end handler never ran in production and liveContextTokens
  // stayed 0 (the 70% headroom brake kept measuring raw accumulation).
  if (e.type === 'message_end') { observeMessageEnd(ctx, e); return; }
  // SA4E-454 dot 8.6 Muc 1: a successful compaction opens a NEW context epoch
  // (the gauge + the read counters + the recovery-read ledger all reset).
  if (e.type === 'compaction_end') { observeCompactionEnd(ctx, e); return; }
  if (e.type === 'message_update') { observeTextDelta(ctx, e); observeThinkingDelta(ctx, e); }
}

/** The evidence collaborators of one guard (the class tracker + the digest + the ledger). */
function createGuardEvidence(options?: RepetitiveGuardOptions): {
  classTracker: FailureClassTracker;
  digest: ToolActivityDigest;
  ledger?: LedgerFile;
  ebvMode: boolean;
} {
  const classTracker = new FailureClassTracker();
  return {
    classTracker,
    // SA4E-445 S1-F3: bounded digest of real tool activity for the checkpoint.
    // SA4E-445 item 5: when an evidence session key is available, successful
    // findings from key tools are harvested into the store as they happen.
    // SA4E-411 P1-2: failures of a tool that has since SUCCEEDED are dropped
    // from the synthesis context (the ledger knows they healed).
    digest: new ToolActivityDigest(options?.sessionId, options?.workspaceRoot, (tool) =>
      classTracker.ledger.isFullyResolved(tool)),
    ledger: loadEvidenceLedger(options),
    ebvMode: options?.ebvMode === true,
  };
}

/** The collaborators of one guard (the state + the evidence + the budgets). */
function createGuardContext(
  session: unknown, hooks: SessionTurnHooks, options: RepetitiveGuardOptions | undefined, state: GuardState,
): GuardContext {
  const evidence = createGuardEvidence(options);
  const ctx: GuardContext = {
    state, classTracker: evidence.classTracker, digest: evidence.digest,
    ledger: evidence.ledger, ebvMode: evidence.ebvMode,
    hooks, session, sessionId: options?.sessionId, workspaceRoot: options?.workspaceRoot,
    // SA4E-445 v2.7 (user decision #59/#70): agents work WITHOUT tool-call or
    // token-headroom limits - context is managed by eviction/compaction, not
    // by stopping the agent. The batch brakes are opt-in (explicit callers).
    enforceBudgets: options?.enforceTurnBudgets === true,
    ...resolveBudget(options),
    trip: (toolName, customMessage) => tripGuard(ctx, toolName, customMessage),
    checkTokenHeadroom: (toolName) => checkTokenHeadroom(ctx, toolName),
  };
  return ctx;
}

/** Create the circuit breaker of one turn. */
export function createRepetitiveToolCallGuard(
  session: unknown,
  hooks: SessionTurnHooks,
  options?: RepetitiveGuardOptions
): RepetitiveToolCallGuard {
  const state = createGuardState(options?.initialTokens ?? 0);
  const ctx = createGuardContext(session, hooks, options, state);
  return {
    observe: (event: unknown) => observe(ctx, event),
    isTripped: () => state.tripped,
    getTripMessage: () => state.tripMessage,
    getTotalToolCalls: () => state.totalToolCallsInTurn,
    isDoomLoop: () => state.doomLoop,
    isBatchBudgetReached: () => state.batchBudgetReached,
    // SA4E-445 JJ2/R5: the gauge measures the CALIBRATED live context (M2).
    ...createLiveContextGauge(ctx, state),
    beginBatch: () => beginBatch(ctx),
    // SA4E-445 P3: the production abort path (turn-pump-session handlePromptAbort).
    abortTurn: (reason?: string) => onTurnAbort(ctx, reason),
  };
}
