/** SA4E-445 — per-session pump configuration and execution (extracted from turn-pump.ts). */

import { usableTokensOf, type ContextBudget } from '../../pi-agent/models/ContextBudget.js';
import { mapAgentEvent, ToolEventTracker, type EventCollector } from '../pi-event-mapper.js';
import {
  createRepetitiveToolCallGuard, createScratchpadGuard, createTruncationGuard,
  type SessionTurnHooks, type RepetitiveToolCallGuard, type TruncationGuard,
} from './turn-guards.js';
import { extractSessionPromptError, getSessionMessageCount, SessionPromptError } from './prompt-error.js';
import { classifyTripReason, type TurnTripReason } from '../turn-trip.js';
import { forwardAutoRetryStatus, withWorkingStatus } from './turn-auto-retry.js';
import type { TurnImage } from './types.js';
import { logger } from '../../logger.js';
import { requestSessionAbort } from './session-abort.js';

/** Per-session pump configuration shared by every prompt of the session. */
export interface TurnPumpContext {
  session: unknown;
  /**
   * Canonical evidence-store key (tab id) resolved ONCE by
   * `resolveEvidenceSessionKey` — the guard's checkpoint writer and every
   * reader must use the same key (SA4E-445 S1).
   */
  evidenceSessionId?: string;
  strictScratchpad?: boolean;
  budget?: ContextBudget;
  workspaceRoot?: string;
  /**
   * SA4E-445 S3 — ONE guard per TURN, reused across its batch prompts (without
   * this the guard reset per prompt and the budget grew 25+25+25… per batch).
   */
  repetitiveGuard?: RepetitiveToolCallGuard;
  /** SA4E-454 1D-1: sink for the SDK auto-retry events (merged into the turn hooks). */
  onWorkingStatus?: (working: boolean, label: string) => void;
}

/**
 * Subscribe → prompt → pump shared by every prompt path.
 * Extracted from turn-pump.ts (SA4E-355) so the abort path can attach
 * the structured trip marker (`tripped` / `tripReason`) the stream loop uses
 * instead of the old `text.startsWith('⚠️')` heuristic.
 */
export async function pumpSessionPrompt(
  ctx: TurnPumpContext, promptText: string, collector: EventCollector,
  tracker: ToolEventTracker, hooks: SessionTurnHooks,
  images?: TurnImage[], approxTokens?: number
): Promise<void> {
  const effectiveHooks = withWorkingStatus(ctx, hooks);
  const guards = createPumpGuards(ctx, ctx.repetitiveGuard, effectiveHooks, approxTokens ?? 0);
  const scratchpadGuard = createScratchpadGuard({ strict: ctx.strictScratchpad, session: ctx.session });
  const beforeMsgCount = getSessionMessageCount(ctx.session);
  const { unsub, getStrictError } = subscribeTurnEvents(
    ctx.session, collector, tracker, effectiveHooks,
    { guard: guards.guard, repetitive: guards.repetitive, scratchpad: scratchpadGuard }
  );
  await executeSubscribedPrompt(ctx.session, promptText, images, {
    collector, beforeMsgCount, guards, unsub, getStrictError,
  });
}

/** prompt → strict/LLM error check → abort triage → unsubscribe. */
async function executeSubscribedPrompt(
  session: unknown, promptText: string, images: TurnImage[] | undefined,
  deps: {
    collector: EventCollector; beforeMsgCount: number;
    guards: ReturnType<typeof createPumpGuards>; unsub: () => void; getStrictError: () => unknown;
  },
): Promise<void> {
  try {
    await executeSessionPrompt(session, promptText, images);
    if (deps.getStrictError()) throw deps.getStrictError();
    const llmError = extractSessionPromptError(session, deps.beforeMsgCount, deps.collector);
    if (llmError) throw new SessionPromptError(llmError);
  } catch (err) {
    if (handlePromptAbort(err, deps.collector, deps.guards.repetitive, deps.guards.guard)) return;
    throw err;
  } finally {
    try { deps.unsub(); } catch {}
  }
}

/** Create truncation + repetitive guards; reset per-batch counter. */
function createPumpGuards(
  ctx: TurnPumpContext, supplied: RepetitiveToolCallGuard | undefined, hooks: SessionTurnHooks, approxTokens: number
): { guard: TruncationGuard; repetitive: RepetitiveToolCallGuard } {
  const truncationGuard = createTruncationGuard(ctx.session, hooks);
  const repetitiveGuard = supplied && !supplied.isTripped()
    ? supplied
    : createRepetitiveToolCallGuard(ctx.session, hooks, {
      budget: ctx.budget, usableTokens: ctx.budget ? usableTokensOf(ctx.budget) : undefined,
      initialTokens: approxTokens, sessionId: ctx.evidenceSessionId, workspaceRoot: ctx.workspaceRoot,
    });
  repetitiveGuard.beginBatch?.();
  return { guard: truncationGuard, repetitive: repetitiveGuard };
}

/**
 * Mark the collector as tripped and append the host's trip banner.
 *
 * SA4E-445 Vòng 6 (WP5 fix) — THE BANNER LIVES IN BOTH CHANNELS.
 * The `⚠️` banner is SYSTEM text (the host's trip notice), NOT the model's
 * pre-tool narration ⇒ it must be appended to the POST-TOOL channel too.
 * Without it, a turn that called a tool loses the notice entirely: the
 * report reads `finalStepText` ONLY when a tool was called (P0-1).
 */
function markTripped(collector: EventCollector, reason: TurnTripReason, message: string): void {
  collector.tripped = true;
  collector.tripReason = reason;
  const banner = `⚠️ ${message}`;
  collector.text += (collector.text ? '\n\n' : '') + banner;
  collector.finalStepText = (collector.finalStepText ?? '') + (collector.finalStepText ? '\n\n' : '') + banner;
}

/** The batch-checkpoint branch: report the trip with its CLASSIFIED reason (P3). */
function markBatchCheckpoint(collector: EventCollector, repetitiveGuard: RepetitiveToolCallGuard): boolean {
  const msg = repetitiveGuard.getTripMessage() ?? 'TOOL_BUDGET_REACHED';
  // SA4E-445 P3: classify the REAL reason — a TOKEN_HEADROOM trip must not
  // be mislabeled as TOOL_BUDGET_REACHED (the old hardcode).
  markTripped(collector, classifyTripReason(msg), msg);
  collector.stopReason = 'batch-budget-reached';
  return true;
}

function handlePromptAbort(
  err: unknown, collector: EventCollector,
  repetitiveGuard: RepetitiveToolCallGuard, guard: TruncationGuard
): boolean {
  const guardTripped = repetitiveGuard.isTripped() || guard.isTripped();
  if (!isAbortError(err) && !guardTripped) return false;
  // SA4E-445 P3: the turn is over — close every in-flight tool call and emit
  // ONE synthetic abort notice carrying the trip reason, BEFORE the abort is
  // reported (0 dangling calls; the model + coordinator learn WHY it died).
  repetitiveGuard.abortTurn?.();
  if (repetitiveGuard.isBatchBudgetReached?.()) return markBatchCheckpoint(collector, repetitiveGuard);
  if (guardTripped) {
    const msg = repetitiveGuard.getTripMessage() ?? guard.getTripMessage() ?? 'Turn stopped by Circuit Breaker to prevent infinite loop.';
    markTripped(collector, 'CIRCUIT_BREAKER', msg);
    collector.stopReason = 'circuit-breaker';
    return true;
  }
  collector.stopReason = 'aborted';
  return true;
}

function isAbortError(err: unknown): boolean {
  if (!err) return false;
  if (typeof DOMException !== 'undefined' && err instanceof DOMException && err.name === 'AbortError') return true;
  const e = err as { name?: unknown; message?: unknown; code?: unknown };
  return (
    e.name === 'AbortError' ||
    e.code === 'ABORT_ERR' ||
    (typeof e.message === 'string' && /abort/i.test(e.message))
  );
}

function subscribeTurnEvents(
  session: unknown, collector: EventCollector, tracker: ToolEventTracker,
  hooks: SessionTurnHooks, guards: { guard: TruncationGuard; repetitive: RepetitiveToolCallGuard; scratchpad: ReturnType<typeof createScratchpadGuard> }
): { unsub: () => void; getStrictError: () => unknown } {
  let strictError: unknown;
  const unsub = (session as { subscribe: (l: (e: unknown) => void) => () => void }).subscribe((event) => {
    // SA4E-454 1D-1: session-level retry events are NOT model output — they
    // are forwarded BEFORE the trip gate so a tripped turn still reports its
    // retry lifecycle to the working bar.
    forwardAutoRetryStatus(event, hooks);
    guards.guard.observe(event);
    guards.repetitive.observe(event);
    try { guards.scratchpad.observe(event); } catch (err) { strictError = err; }
    // SA4E-445 Bug #4: a circuit breaker already aborted this turn — anything
    // the model still emits is garbage from a run the system stopped (UAT:
    // " but it it it it it it" landed in the transcript AFTER the failure)..
    // Block it at the SOURCE: neither recorded into the reply collector nor
    // forwarded to onToken/onThinking. The trip notice itself travels through
    // hooks.onToolEvent directly (inside trip()), so it is never gated.
    if (guards.repetitive.isTripped() || guards.guard.isTripped()) return;
    forwardLive(event, collector, tracker, hooks);
  });
  return { unsub, getStrictError: () => strictError };
}

function forwardLive(
  event: unknown, collector: EventCollector, tracker: ToolEventTracker, hooks: SessionTurnHooks
): void {
  const previousChunkCount = collector.chunks.length;
  try {
    const live = tracker.observe(event as never);
    if (live && hooks.onToolEvent) { try { hooks.onToolEvent(live); } catch {} }
    mapAgentEvent(event as never, collector);
  } catch {}
  if (collector.chunks.length === previousChunkCount) return;
  const last = collector.chunks[collector.chunks.length - 1];
  if (last?.type === 'text' && last.content) hooks.onToken?.(last.content);
  if (last?.type === 'thinking' && last.content) hooks.onThinking?.(last.content);
}

async function executeSessionPrompt(session: unknown, promptText: string, images?: TurnImage[]): Promise<void> {
  const s = session as { prompt: (t: string, o?: { images?: unknown[] }) => Promise<void> };
  const imgOpts = images?.length ? { images: images.map((im) => ({ type: 'image' as const, data: im.data, mimeType: im.mimeType })) } : undefined;
  await s.prompt(promptText, imgOpts);
}