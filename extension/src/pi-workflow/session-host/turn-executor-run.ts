/**
 * SA4E-445 — the TURN BODY of the session prompt-turn executor: the guard
 * setup, the auto-chunking decision and the model call. The peer turn is
 * NEVER auto-chunked (A1): the worker work loop owns the continuation rounds.
 */
import { DEFAULT_AUTO_CHUNK_CONFIG } from '../../pi-agent/context-budget-auto-split.js';
import { estimateTokenCount } from '../../pi-agent/prompt-compressor.js';
import { ToolEventTracker, type EventCollector, type ToolLiveEvent } from '../pi-event-mapper.js';
import { createRepetitiveToolCallGuard, type SessionTurnHooks } from './turn-guards.js';
import { guardOptions } from './turn-executor-guard.js';
import { pumpSessionPrompt, type TurnPumpContext } from './turn-pump.js';
import { prepareTurnPrompt } from './prompt-context-split.js';
import { runChunkedTurn, type ChunkTurnOutput } from './turn-chunked.js';
import { toNormalizedToolCalls } from './turn-tool-calls.js';
import { promptOf, visibleTextOf } from './turn-visible-prompt.js';
import { appendMissingVerifiedFindings } from './coordinator-verified-appendix.js';
import { sanitizeVisibleReport } from './turn-report-sanitize.js';
import { shouldAutoChunk } from './turn-chunk-decision.js';
import { disableThinking, restoreThinking } from './turn-thinking-level.js';

// SA4E-445: re-export the extracted helpers (the public API is unchanged).
export { promptOf } from './turn-visible-prompt.js';
import type { SessionTurnResult, SessionTurnOptions, TurnImage } from './types.js';
import type { TurnState } from './turn-executor-state.js';
import { logger } from '../../logger.js';

/** The per-turn guard + hooks of one turn. */
interface TurnRuntime {
  hooks: SessionTurnHooks; turnCtx: TurnPumpContext;
  repetitiveGuard: ReturnType<typeof createRepetitiveToolCallGuard>;
}

/**
 * Build the hooks, the guard and the pump context of ONE turn. SA4E-445 FIX
 * — the worker loop carries the guard's absolute counter into the next turn
 * (`priorUsedTokens`); the history is the base. NEVER summed.
 */
function createTurnRuntime(state: TurnState, opts: SessionTurnOptions | undefined, turnOriginTag: string,
  onToken?: (t: string) => void, onToolEvent?: (e: ToolLiveEvent) => void, onThinking?: (t: string) => void,
  promptTokens = 0): TurnRuntime {
  const hooks: SessionTurnHooks = { onToken, onToolEvent, onThinking };
  // SA4E-445 S3: reuse the stream loop's per-turn guard when present (batch
  // + loop continuations share one token budget); otherwise create one for
  // this turn. The old code re-created it on every prompt, so the 25-call
  // budget and the token estimate reset each batch — 25+25+25… effective.
  const guardHooks: SessionTurnHooks = {
    onToken: (t) => hooks.onToken?.(t),
    onToolEvent: (e) => hooks.onToolEvent?.(e),
    onThinking: (t) => hooks.onThinking?.(t),
  };
  const repetitiveGuard = opts?.repetitiveGuard
    ?? createRepetitiveToolCallGuard(state.session, guardHooks, guardOptions(state, opts, turnOriginTag, promptTokens));
  return {
    hooks,
    turnCtx: { ...state.pumpCtx, repetitiveGuard, ...(opts?.onCompactionEnd ? { onCompactionEnd: opts.onCompactionEnd } : {}) },
    repetitiveGuard,
  };
}

/** ONE model call (the chunked path lives in turn-chunked.ts). */
async function runOnce(turnCtx: TurnPumpContext, hooks: SessionTurnHooks, promptText: string,
  images: TurnImage[] | undefined, withImages: boolean, approxTokens: number): Promise<ChunkTurnOutput> {
  const localCollector: EventCollector = { chunks: [], toolCalls: [], text: '', thinking: '' };
  await pumpSessionPrompt(turnCtx, promptText, localCollector, new ToolEventTracker(), hooks,
    withImages ? images : undefined, approxTokens);
  return { text: localCollector.text, toolCalls: toNormalizedToolCalls(localCollector.toolCalls) };
}

/** Y7: the sanitized text after the LAST tool call (undefined when none) — Vòng 2 mục 4b: the COORDINATOR text carries the host appendix. */
function pickFinalStep(collector: EventCollector, workspaceRoot?: string, sessionId?: string, turnOrigin?: string): string | undefined {
  const raw = collector.finalStepText;
  if (!raw || raw.trim().length === 0) return undefined;
  const visible = sanitizeVisibleReport(raw, workspaceRoot, sessionId);
  return workspaceRoot && sessionId && turnOrigin !== 'peer' ? appendMissingVerifiedFindings(visible, workspaceRoot, sessionId) : visible;
}

/** The SINGLE-turn path: one pump, one reply (the chunked path lives in turn-chunked.ts). */
async function runSingleTurn(ctx: TurnPumpContext, hooks: SessionTurnHooks, text: string,
  recordHistoryGrowth: (turnText: string, replyText: string) => void,
  getFile: () => string | undefined, images?: TurnImage[], approxTokens?: number,
  turnOriginTag = 'user'): Promise<SessionTurnResult> {
  const collector: EventCollector = { chunks: [], toolCalls: [], text: '', thinking: '' };
  await pumpSessionPrompt(ctx, text, collector, new ToolEventTracker(), hooks, images, approxTokens);
  recordHistoryGrowth(text, collector.text);
  const toolCalls = toNormalizedToolCalls(collector.toolCalls);
  const finalStepText = pickFinalStep(collector, ctx.workspaceRoot, ctx.evidenceSessionId, turnOriginTag);
  return {
    // SA4E-445 BB6: a PEER turn NEVER substitutes the raw thinking for its report.
    // SA4E-445 Lane B: the visible text is async (the host recalls the findings).
    text: await visibleTextOf(collector, ctx.workspaceRoot, ctx.evidenceSessionId, turnOriginTag),
    ...(finalStepText ? { finalStepText } : {}),
    toolCalls,
    sessionFile: getFile(),
    ...(collector.stopReason ? { stopReason: collector.stopReason } : {}),
    ...(collector.tripped ? { tripped: true } : {}),
    ...(collector.tripReason ? { tripReason: collector.tripReason } : {}),
    // SA4E-445 FIX: report the ABSOLUTE context estimate of the session.
    ...(ctx.repetitiveGuard?.getUsedTokens ? { usedTokens: ctx.repetitiveGuard.getUsedTokens() } : {}),
  };
}

/** The chunked path of a USER turn (a PEER turn is never chunked — A1). */
async function chunkedTurn(state: TurnState, runtime: TurnRuntime, prepared: ReturnType<typeof prepareTurnPrompt>,
  images: TurnImage[] | undefined): Promise<SessionTurnResult> {
  const runOnceForTurn = (s: string, withImages?: boolean) =>
    runOnce(runtime.turnCtx, runtime.hooks, s, images, withImages === true, state.historyTokens);
  const out = await runChunkedTurn(prepared.effectiveText, runOnceForTurn,
    state.recordHistoryGrowth, state.getFile, images, () => runtime.repetitiveGuard.isTripped());
  // SA4E-445 U6: the chunked final answer is a report too — same system-check.
  return { ...out, text: sanitizeVisibleReport(out.text, state.workspaceRoot, state.pumpCtx.evidenceSessionId) };
}

/** SA4E-472: prepend the Self-RAG gate's context block to a USER turn (never peer/host-control turns). */
async function withRetrievedContext(state: TurnState, query: string, prompt: string, origin: string): Promise<string> {
  if (origin !== 'user' || !state.retrievalGate) return prompt;
  const block = await state.retrievalGate.contextBlockFor(query, state.tabId);
  return block ? `${block}\n\n${prompt}` : prompt;
}
/** Run the turn (the chunked path or the single path). */
async function executeTurn(state: TurnState, runtime: TurnRuntime, text: string, turnOriginTag: string,
  opts: SessionTurnOptions | undefined): Promise<SessionTurnResult> {
  const promptText = await withRetrievedContext(state, text, promptOf(state, text, turnOriginTag), turnOriginTag);
  const prepared = prepareTurnPrompt(promptText, state.tier, DEFAULT_AUTO_CHUNK_CONFIG, state.chunkThreshold());
  state.addHistoryTokens(estimateTokenCount(prepared.effectiveText));
  const images = opts?.images;
  // SA4E-445 A1/AA5: a PEER turn is NEVER auto-chunked, and the COORDINATOR's
  // `[AUTO-DELEGATION]` prompt is INDIVISIBLE (chunking it split Round 1 from
  // Round 2 — UAT 2026-11-30, session `67fda168`).
  // SA4E-445 round 5: a HOST CONTROL turn (a continuation / a synthesis / a
  // peer inbound) is an INSTRUCTION, never split + re-synthesized (live run
  // `preuat-qwen16k-r2`: the synthesis prompt re-sent the finished report and
  // exhausted the 16K context window).
  if (shouldAutoChunk(prepared.effectiveText, prepared.shouldChunk, turnOriginTag, opts)) {
    return await chunkedTurn(state, runtime, prepared, images);
  }
  return await runSingleTurn(runtime.turnCtx, runtime.hooks, prepared.effectiveText,
    state.recordHistoryGrowth, state.getFile, images, state.historyTokens, turnOriginTag);
}

/** Lock tools for synthesis turn. */
function lockSynthesisTools(opts: SessionTurnOptions | undefined, setToolsLocked?: TurnState['setToolsLocked']): void {
  if (opts?.synthesisMode !== true) return;
  if (opts.lockAllTools === true) setToolsLocked?.(true, true);
  else setToolsLocked?.(true);
}

/** Reset turn origin after turn completion. */
function resetTurnOrigin(state: TurnState): void {
  if (state.turnOrigin) state.turnOrigin.current = 'user';
}

/** Run ONE turn of the session host (chunked or single). */
export async function runOwnTurn(state: TurnState, text: string,
  onToken?: (t: string) => void, onToolEvent?: (e: ToolLiveEvent) => void,
  onThinking?: (t: string) => void, opts?: SessionTurnOptions): Promise<SessionTurnResult> {
  const turnOriginTag = opts?.turnOrigin ?? 'user';
  if (state.turnOrigin) state.turnOrigin.current = turnOriginTag;
  if (turnOriginTag === 'peer') logger.debug('peer turn started', { turnOrigin: turnOriginTag });
  const promptTokens = estimateTokenCount(text);
  const runtime = createTurnRuntime(state, opts, turnOriginTag, onToken, onToolEvent, onThinking, promptTokens);
  const forced = opts?.lockAllTools === true || opts?.disableThinking === true;
  const thinking = forced ? await disableThinking(state) : { changed: false };
  try {
    lockSynthesisTools(opts, state.setToolsLocked);
    return await executeTurn(state, runtime, text, turnOriginTag, opts);
  } finally {
    if (forced) await restoreThinking(state, thinking);
    if (opts?.synthesisMode) state.setToolsLocked?.(false);
    resetTurnOrigin(state);
  }
}
