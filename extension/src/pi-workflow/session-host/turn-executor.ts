/**
 * SA4E-355 UAT fix #2: session prompt-turn executor for the PiAgentSessionHost.
 * Owns approximate history growth, auto-chunking, and subscribe/prompt/pump
 * over the real AgentSession (with truncation + SA4E-421 scratchpad guards).
 */
import {
  DEFAULT_AUTO_CHUNK_CONFIG,
  chunkPrompt,
  synthesizeChunks,
} from '../../pi-agent/context-budget-auto-split.js';
import { estimateTokenCount } from '../../pi-agent/prompt-compressor.js';
import { usableTokensOf } from '../../pi-agent/models/ContextBudget.js';
import { mapAgentEvent, ToolEventTracker, type EventCollector, type ToolLiveEvent } from '../pi-event-mapper.js';
import { createScratchpadGuard, createTruncationGuard, type SessionTurnHooks } from './turn-guards.js';
import { prepareTurnPrompt } from './prompt-context-split.js';
import { extractSessionPromptError, getSessionMessageCount, SessionPromptError } from './prompt-error.js';
import type { NormalizedToolCall } from '../types/executor.types.js';
import type { SessionHost, SessionTurnResult, SessionTier } from './types.js';
import type { ContextBudget } from '../../pi-agent/models/ContextBudget';
import type { TurnOriginTracker } from '../peer/types.js';
import { logger } from '../../logger.js';

/** Builds SessionHost.promptTurn with history-aware auto-chunking and single-flight locking. */
export function createSessionPromptTurn(
  session: unknown,
  tier: SessionTier,
  budget: ContextBudget,
  getFile: () => string | undefined,
  turnOrigin?: TurnOriginTracker,
  strictScratchpad?: boolean
): SessionHost['promptTurn'] {
  let approxHistoryTokens = 0;
  const recordHistoryGrowth = (turnText: string, replyText: string): void => {
    approxHistoryTokens += estimateTokenCount(turnText) + estimateTokenCount(replyText);
  };
  const chunkThreshold = () => ({ usableTokens: usableTokensOf(budget), historyTokens: approxHistoryTokens });

  const runOwnTurn = async (
    text: string,
    onToken?: (t: string) => void,
    onToolEvent?: (e: ToolLiveEvent) => void,
    onThinking?: (t: string) => void,
    opts?: import('./types.js').SessionTurnOptions
  ): Promise<SessionTurnResult> => {
    const turnOriginTag = opts?.turnOrigin ?? 'user';
    if (turnOrigin) turnOrigin.current = turnOriginTag;
    if (turnOriginTag === 'peer') logger.debug('peer turn started', { turnOrigin: turnOriginTag });
    const hooks: SessionTurnHooks = { onToken, onToolEvent, onThinking };
    const images = opts?.images;
    const runOnce = async (promptText: string, withImages?: boolean): Promise<string> => {
      const localCollector: EventCollector = { chunks: [], toolCalls: [], text: '', thinking: '' };
      await promptSession(session, promptText, localCollector, new ToolEventTracker(), hooks, withImages ? images : undefined, strictScratchpad);
      return localCollector.text;
    };
    try {
      const prepared = prepareTurnPrompt(text, tier, DEFAULT_AUTO_CHUNK_CONFIG, chunkThreshold());
      approxHistoryTokens += estimateTokenCount(prepared.effectiveText);
      if (prepared.shouldChunk) {
        return await runChunkedTurn(prepared.effectiveText, runOnce, recordHistoryGrowth, getFile, images);
      }
      return await runSingleTurn(session, hooks, prepared.effectiveText, recordHistoryGrowth, getFile, images, strictScratchpad);
    } finally {
      if (turnOrigin) turnOrigin.current = 'user';
    }
  };

  // S-03 (SEC-01/C1 L2): single-flight FIFO lock per session host.
  let inFlight: Promise<unknown> = Promise.resolve();
  return async function promptTurn(
    text: string,
    onToken?: (t: string) => void,
    onToolEvent?: (e: ToolLiveEvent) => void,
    onThinking?: (t: string) => void,
    opts?: import('./types.js').SessionTurnOptions
  ): Promise<SessionTurnResult> {
    const mine = (async () => {
      try { await inFlight; } catch { /* join chain even if prior turn failed */ }
      if (opts?.turnOrigin === 'peer') logger.debug('turn chain join', { turnOrigin: opts.turnOrigin });
      return runOwnTurn(text, onToken, onToolEvent, onThinking, opts);
    })();
    inFlight = mine.then(() => undefined, () => undefined);
    return mine;
  };
}

/** SA4E-334 UAT fix #2 chunked path: prompt per chunk, synthesize, then final pass. */
async function runChunkedTurn(
  text: string,
  runOnce: (promptText: string, withImages?: boolean) => Promise<string>,
  recordHistoryGrowth: (turnText: string, replyText: string) => void,
  getFile: () => string | undefined,
  images?: import('./types.js').TurnImage[]
): Promise<SessionTurnResult> {
  const chunks = chunkPrompt(text, DEFAULT_AUTO_CHUNK_CONFIG.maxTokensPerChunk);
  const parts: string[] = [];
  for (let i = 0; i < chunks.length; i++) {
    parts.push(await runOnce(chunks[i], i === 0 && !!images));
  }
  const combined = synthesizeChunks(parts);
  const final = await runOnce(`Synthesize the following parts into a coherent final answer:\n${combined}`);
  recordHistoryGrowth(combined, final);
  return { text: final, toolCalls: [], sessionFile: getFile() };
}

/** Single-prompt path: one subscribe/prompt cycle, tool calls mapped into the result. */
async function runSingleTurn(
  session: unknown,
  hooks: SessionTurnHooks,
  text: string,
  recordHistoryGrowth: (turnText: string, replyText: string) => void,
  getFile: () => string | undefined,
  images?: import('./types.js').TurnImage[],
  strictScratchpad?: boolean
): Promise<SessionTurnResult> {
  const collector: EventCollector = { chunks: [], toolCalls: [], text: '', thinking: '' };
  await promptSession(session, text, collector, new ToolEventTracker(), hooks, images, strictScratchpad);
  recordHistoryGrowth(text, collector.text);
  return {
    text: collector.text,
    toolCalls: (collector.toolCalls as NormalizedToolCall[]).map((t) => ({
      id: String(t.id),
      name: String(t.name),
      arguments: (t.arguments ?? {}) as Record<string, unknown>,
    })),
    sessionFile: getFile(),
    ...(collector.stopReason ? { stopReason: collector.stopReason } : {}),
  };
}

/** Subscribe → prompt → unsubscribe pump shared by every prompt path. */
async function promptSession(
  session: unknown,
  promptText: string,
  collector: EventCollector,
  tracker: ToolEventTracker,
  hooks: SessionTurnHooks,
  images?: import('./types.js').TurnImage[],
  strictScratchpad?: boolean
): Promise<void> {
  const guard = createTruncationGuard(session, hooks);
  const scratchpadGuard = createScratchpadGuard({ strict: strictScratchpad, session });
  const beforeMsgCount = getSessionMessageCount(session);
  let strictError: unknown;
  const unsub = (session as { subscribe: (l: (e: unknown) => void) => () => void }).subscribe((event) => {
    guard.observe(event);
    try { scratchpadGuard.observe(event); } catch (err) { strictError = err; }
    try {
      const live = tracker.observe(event as never);
      if (live && hooks.onToolEvent) { try { hooks.onToolEvent(live); } catch {} }
      mapAgentEvent(event as never, collector);
    } catch {}
    const last = collector.chunks[collector.chunks.length - 1];
    if (last?.type === 'text' && last.content) hooks.onToken?.(last.content);
    if (last?.type === 'thinking' && last.content) hooks.onThinking?.(last.content);
  });
  try {
    if (images && images.length > 0) {
      const imageContent = images.map((im) => ({ type: 'image' as const, data: im.data, mimeType: im.mimeType }));
      await (session as { prompt: (t: string, o?: { images?: unknown[] }) => Promise<void> }).prompt(promptText, { images: imageContent });
    } else {
      await (session as { prompt: (t: string) => Promise<void> }).prompt(promptText);
    }
    if (strictError) throw strictError;
    const llmError = extractSessionPromptError(session, beforeMsgCount, collector);
    if (llmError) throw new SessionPromptError(llmError);
  } finally {
    try { unsub(); } catch {}
  }
}
