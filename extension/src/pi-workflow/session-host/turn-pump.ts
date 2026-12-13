/**
 * SA4E-355: subscribe → prompt → pump over ONE AgentSession turn, with the
 * truncation / repetitive-tool / scratchpad guards attached.
 *
 * Extracted from turn-executor.ts (SA4E-445 S2) so the abort path can attach
 * the STRUCTURED trip marker (`tripped` / `tripReason`) the stream loop uses
 * instead of the old `text.startsWith('⚠️')` heuristic. The ⚠️ warning is
 * still APPENDED to `collector.text` for the chat UI (backward compatible).
 */
import { usableTokensOf, type ContextBudget } from '../../pi-agent/models/ContextBudget.js';
import { mapAgentEvent, ToolEventTracker, type EventCollector } from '../pi-event-mapper.js';
import {
  createRepetitiveToolCallGuard, createScratchpadGuard, createTruncationGuard,
  type SessionTurnHooks, type RepetitiveToolCallGuard, type TruncationGuard,
} from './turn-guards.js';
import { classifyTripReason, type TurnTripReason } from '../turn-trip.js';
import { forwardAutoRetryStatus } from './turn-auto-retry.js';
import type { TurnImage } from './types.js';

/** Per-session pump configuration shared by every prompt of the session. */
export { TurnPumpContext } from './turn-pump-session.js';

export function isAbortError(err: unknown): boolean {
  if (!err) return false;
  if (typeof DOMException !== 'undefined' && err instanceof DOMException && err.name === 'AbortError') return true;
  const e = err as { name?: unknown; message?: unknown; code?: unknown };
  return (
    e.name === 'AbortError' ||
    e.code === 'ABORT_ERR' ||
    (typeof e.message === 'string' && /abort/i.test(e.message))
  );
}

/**
 * Marks the collector guard-tripped and appends the legacy display warning.
 *
 * SA4E-445 Vòng 6 (WP5 fix) — the banner is SYSTEM text ⇒ it is appended to
 * the POST-TOOL channel too (the report reads `finalStepText` ONLY when a
 * tool was called — P0-1). Kept in sync with `turn-pump-session.ts`.
 */
function markTripped(collector: EventCollector, reason: TurnTripReason, message: string): void {
  collector.tripped = true;
  collector.tripReason = reason;
  const banner = `⚠️ ${message}`;
  collector.text += (collector.text ? '\n\n' : '') + banner;
  collector.finalStepText = (collector.finalStepText ?? '') + (collector.finalStepText ? '\n\n' : '') + banner;
}

function handlePromptAbort(
  err: unknown, collector: EventCollector,
  repetitiveGuard: RepetitiveToolCallGuard, guard: TruncationGuard
): boolean {
  const guardTripped = repetitiveGuard.isTripped() || guard.isTripped();
  if (!isAbortError(err) && !guardTripped) return false;
  if (repetitiveGuard.isBatchBudgetReached?.()) {
    const msg = repetitiveGuard.getTripMessage() ?? 'TOOL_BUDGET_REACHED';
    markTripped(collector, classifyTripReason(msg), msg);
    collector.stopReason = 'batch-budget-reached';
    return true;
  }
  if (guardTripped) {
    const msg = repetitiveGuard.getTripMessage() ?? guard.getTripMessage() ?? 'Turn stopped by Circuit Breaker to prevent infinite loop.';
    markTripped(collector, 'CIRCUIT_BREAKER', msg);
    collector.stopReason = 'circuit-breaker';
    return true;
  }
  collector.stopReason = 'aborted';
  return true;
}

function subscribeTurnEvents(
  session: unknown, collector: EventCollector, tracker: ToolEventTracker,
  hooks: SessionTurnHooks, guards: { guard: TruncationGuard; repetitive: RepetitiveToolCallGuard; scratchpad: ReturnType<typeof createScratchpadGuard> }
): { unsub: () => void; getStrictError: () => unknown } {
  let strictError: unknown;
  const unsub = (session as { subscribe: (l: (e: unknown) => void) => () => void }).subscribe((event) => {
    forwardAutoRetryStatus(event, hooks);
    guards.guard.observe(event);
    guards.repetitive.observe(event);
    try { guards.scratchpad.observe(event); } catch (err) { strictError = err; }
    // SA4E-445 Bug #4: a circuit breaker already aborted this turn — anything
    // the model still emits is garbage from a run the system stopped (UAT:
    // " but it it it it it it" landed in the transcript AFTER the failure).
    // Block it at the SOURCE: neither recorded into the reply collector nor
    // forwarded to onToken/onThinking. The trip notice itself travels through
    // hooks.onToolEvent directly (inside trip()), so it is never gated.
    if (guards.repetitive.isTripped() || guards.guard.isTripped()) return;
    forwardLive(event, collector, tracker, hooks);
  });
  return { unsub, getStrictError: () => strictError };
}

/** Record one live event into the reply collector, then forward its last chunk. */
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

/** Subscribe → prompt → unsubscribe pump shared by every prompt path. */
export { pumpSessionPrompt } from './turn-pump-session.js';
