/**
 * LLM-based compaction of FULL capped thinking before continuation.
 *
 * The raw thinking is ALWAYS streamed live to the UI and saved verbatim to
 * the Session Temp KB (`tkb-N`). When the thinking budget trips, this helper
 * asks the LLM (with `disableThinking: true`, bounded timeout, ratio guard)
 * to compact the FULL reasoning into a faithful continuation summary instead
 * of chopping it down to a 500-char tail.
 *
 * FAIL-OPEN: missing LLM, timeout, error, empty reply, or non-compressing
 * output returns `undefined` so the caller smoothly falls back to the
 * deterministic Key-Points Digest + Temp KB reference.
 */
import * as crypto from 'node:crypto';
import type { StreamHandler } from '../../mcp/stream-handler.js';
import type { AssistantRepetitionMonitor } from '../assistant-repetition-monitor.js';
import { withReasoningHeadroom } from '../peer/llm-output-budget.js';
import type { CompactionLlm } from '../peer/worker-compaction-llm-types.js';
import {
  buildThinkingBudgetContinuationPrompt,
  handleLoopContinuation,
  type LoopReason,
  type ThinkingCapKbContext,
  type ThinkingContinuationCtx,
} from './thinking-budget-cap.js';
import { thinkingTierLabel } from './thinking-budget-cap-window.js';
import {
  keyPointDigestLines,
  offloadCappedThinkingToTempKb,
  tempKbReferenceLine,
} from './thinking-cap-temp-kb.js';
import type { StreamLoopKind } from '../stream-loop-continuation.js';
import { HARNESS_TIMEOUTS_MS } from '../../config/harness-constants.js';

export const THINKING_CAP_COMPACT_TIMEOUT_MS = HARNESS_TIMEOUTS_MS.thinkingCapCompact;
export const THINKING_CAP_COMPACT_MAX_OUTPUT_TOKENS = 500;
export const THINKING_CAP_COMPACT_MAX_INPUT_CHARS = 24_000;
export const THINKING_CAP_COMPACT_MAX_RATIO = 0.75;

function buildCompactPrompt(fullThinking: string, originalTask?: string): string {
  const input = fullThinking.slice(-THINKING_CAP_COMPACT_MAX_INPUT_CHARS);
  const taskLine = originalTask?.trim()
    ? `Original user task: ${originalTask.trim().slice(0, 400)}\n\n`
    : '';
  return (
    `${taskLine}Compact the following agent reasoning into a concise, faithful summary (max ~300 words) so the agent can continue seamlessly without re-deriving anything.\n` +
    'Preserve ONLY:\n' +
    '1. Verified facts, exact file paths, line numbers, and measurements seen.\n' +
    '2. Dead ends / hypotheses already ruled out.\n' +
    '3. Exact next concrete step.\n' +
    'Write in the same language as the original user task when provided. Output the summary directly — no preamble.\n\n' +
    `"""\n${input}\n"""`
  );
}

/**
 * Compact full capped thinking via the LLM (fail-open → undefined).
 */
export async function compactCappedThinkingWithLlm(
  llm: CompactionLlm | undefined,
  fullThinking: string | undefined,
  originalTask?: string,
): Promise<string | undefined> {
  const rawInput = (fullThinking ?? '').trim();
  if (!llm || rawInput.length < 400) return undefined;
  try {
    const raw = await llm.chat(
      [{ role: 'user', content: buildCompactPrompt(rawInput, originalTask) }],
      {
        maxTokens: withReasoningHeadroom(THINKING_CAP_COMPACT_MAX_OUTPUT_TOKENS),
        signal: AbortSignal.timeout(THINKING_CAP_COMPACT_TIMEOUT_MS),
        disableThinking: true,
      },
    );
    const compacted = (raw ?? '').trim();
    if (compacted.length < 40) return undefined;
    const denominator = Math.min(rawInput.length, THINKING_CAP_COMPACT_MAX_INPUT_CHARS);
    if (compacted.length >= denominator * THINKING_CAP_COMPACT_MAX_RATIO) return undefined;
    return compacted;
  } catch {
    return undefined;
  }
}

/** Format the continuation prompt header for an LLM-compacted thinking block. */
export function llmCompactedThinkingLines(compacted: string): string[] {
  return [
    'LLM-compacted summary of your full prior reasoning (keep building from this — do NOT re-derive from scratch):',
    '"""',
    compacted,
    '"""',
  ];
}

export interface AsyncThinkingCapArgs {
  llm?: CompactionLlm;
  loopKind: StreamLoopKind;
  loopReason?: LoopReason;
  monitors: { thinking: AssistantRepetitionMonitor; answer: AssistantRepetitionMonitor };
  streamHandler: StreamHandler;
  nodeId: string;
  turnStart: number;
  streamId: string;
  originalTask?: string;
  ctx: ThinkingContinuationCtx;
  nCtx?: number;
  kb: ThinkingCapKbContext;
}

/** Offload FULL thinking to Temp KB, compact via LLM (fail-open), emit clear notice. */
export async function handleThinkingCapContinuationAsync(
  a: AsyncThinkingCapArgs,
): Promise<{ promptText: string; nextStreamId: string }> {
  const offload = offloadCappedThinkingToTempKb(a.kb);
  const compacted = await compactCappedThinkingWithLlm(a.llm, a.kb.fullThinking, a.originalTask);
  if (!compacted) {
    return handleLoopContinuation(
      a.loopKind, a.loopReason, a.monitors, a.streamHandler,
      a.nodeId, a.turnStart, a.streamId, a.originalTask, a.ctx, a.nCtx, a.kb,
    );
  }
  const tier = thinkingTierLabel(a.nCtx);
  const saved = offload.tkbId ? `full thinking saved to Temp KB: ${offload.tkbId} & ` : '';
  const noticeId = crypto.randomUUID() + '-thinking-budget-notice';
  a.streamHandler.emitToken(a.nodeId, `_(↻ Thinking token budget reached (${tier}) — ${saved}compacted via LLM, continuing…)_`, noticeId);
  a.streamHandler.emitComplete(a.nodeId, 0, noticeId);
  const kbLines = [...llmCompactedThinkingLines(compacted), ...keyPointDigestLines(offload.keyPoints), ...tempKbReferenceLine(offload.tkbId)];
  return {
    promptText: buildThinkingBudgetContinuationPrompt(a.monitors.thinking.uniqueTail(500), a.originalTask, a.ctx, a.nCtx, kbLines),
    nextStreamId: crypto.randomUUID(),
  };
}
