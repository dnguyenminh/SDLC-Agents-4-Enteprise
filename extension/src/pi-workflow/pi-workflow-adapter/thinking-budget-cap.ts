/**
 * Guardrail for the thinking token budget — the ceiling SCALES with the window.
 *
 * Prevents excessive reasoning from exhausting the context window and the
 * output budget. When the thinking exceeds the safe ceiling, it triggers an
 * auto-continuation prompt directing the model to stop ruminating and
 * immediately take concrete tool actions.
 *
 * SA4E-454: the ceiling is no longer binary. The old rule was "≤16K ⇒ 4.000
 * chars, >16K ⇒ NO ceiling" (the 16384 cliff); now it is 4.000 / 8.000 /
 * 14.000 / uncapped for the 16K / 32K / 64K / ≥128K tiers, and the user
 * setting `sdlcAgents.harness.thinkingCapChars` overrides it at every tier.
 * The window table + the constants live in `thinking-budget-cap-window.ts`.
 */
import * as crypto from 'node:crypto';
import type { StreamHandler } from '../../mcp/stream-handler.js';
import type { AssistantRepetitionMonitor } from '../assistant-repetition-monitor.js';
import {
  buildLoopContinuationPrompt,
  taskAnchorLine,
  type StreamLoopKind,
} from '../stream-loop-continuation.js';
import { emitLoopNotice } from './batch-continuation-bridge.js';
import {
  coordinatorLines,
  STRICT_GROUNDING_RULE,
  type ThinkingContinuationCtx,
} from './thinking-budget-coordinator.js';
import {
  harnessThinkingCapOverride,
  resolveThinkingCapChars,
  thinkingTierLabel,
  SMALL_TIER_MAX_THINKING_CHARS,
  SMALL_TIER_MAX_THINKING_TOKENS,
  type ThinkingCapOptions,
} from './thinking-budget-cap-window.js';
import {
  keyPointDigestLines,
  offloadCappedThinkingToTempKb,
  tempKbReferenceLine,
  type ThinkingCapKbContext,
} from './thinking-cap-temp-kb.js';

export type { ThinkingCapKbContext };

export { SMALL_TIER_MAX_THINKING_TOKENS, SMALL_TIER_MAX_THINKING_CHARS };
export type { ThinkingCapOptions };
export { STRICT_GROUNDING_RULE };
export type { ThinkingContinuationCtx };

export type LoopReason = 'repetition' | 'thinking_budget_exceeded';

/**
 * Resolves max thinking chars allowed before triggering budget warning.
 *
 * SA4E-454: the ceiling SCALES with the window (the 16384 cliff is gone):
 * 16K → 4.000, 32K → 8.000, 64K → 14.000, ≥128K → no ceiling. The user
 * setting (`sdlcAgents.harness.thinkingCapChars`) overrides it at every tier.
 */
export function resolveMaxThinkingChars(opts?: ThinkingCapOptions): number | undefined {
  if (opts?.maxThinkingChars && opts.maxThinkingChars > 0) return opts.maxThinkingChars;
  if (opts?.maxThinkingTokens && opts.maxThinkingTokens > 0) return opts.maxThinkingTokens * 4;
  const override = opts?.thinkingCapChars ?? harnessThinkingCapOverride();
  const runtime = (opts?.modelMaxTokens || opts?.cEff || opts?.budgetPolicy)
    ? { maxTokens: opts.modelMaxTokens, cEff: opts.cEff, policy: opts.budgetPolicy }
    : undefined;
  return resolveThinkingCapChars(opts?.nCtx, override, runtime);
}

/** Checks whether accumulated thinking characters exceed the budget ceiling. */
export function isThinkingBudgetExceeded(accumulatedChars: number, opts?: ThinkingCapOptions): boolean {
  const max = resolveMaxThinkingChars(opts);
  return typeof max === 'number' && accumulatedChars >= max;
}

/** The neutral window description used when the tier is not the 16K tier. */
function thinkingWindowDescription(nCtx: number | undefined): string {
  const tier = thinkingTierLabel(nCtx);
  return tier === 'unknown tier' ? 'tier unknown' : tier;
}

export function buildThinkingBudgetNoticeText(exhausted: boolean, nCtx?: number, tkbId?: string): string {
  const tier = thinkingTierLabel(nCtx);
  const saved = !exhausted && tkbId ? `saved to Temp KB: ${tkbId}, ` : '';
  if (tier === '16K tier') {
    return exhausted
      ? '_(⏹ Thinking token budget limit reached on small context (<= 16K); stopped here. Narrow the request and retry.)_'
      : `_(↻ Thinking token budget reached for small context — ${saved}transitioning directly to tool execution…)_`;
  }
  const description = thinkingWindowDescription(nCtx);
  return exhausted
    ? `_(⏹ Thinking token budget limit reached on context window (${description}); stopped here. Narrow the request and retry.)_`
    : `_(↻ Thinking token budget reached on context window (${description}) — ${saved}transitioning directly to tool execution…)_`;
}

/** SA4E-445 X8: the Coordinator's anti-fabrication lines live in `thinking-budget-coordinator.ts`. */

export function buildThinkingBudgetContinuationPrompt(
  anchor: string,
  originalTask?: string,
  ctx?: ThinkingContinuationCtx,
  nCtx?: number,
  kbDigestLines?: readonly string[],
): string {
  const trimmed = (anchor || '').trim();
  const tier = thinkingTierLabel(nCtx);
  const description = thinkingWindowDescription(nCtx);
  const lines = [
    tier === '16K tier'
      ? '[SYSTEM NOTE] Your previous turn exceeded the safe thinking token budget on small context window (<= 16K).'
      : `[SYSTEM NOTE] Your previous turn exceeded the safe thinking token budget on context window (${description}).`,
    'To preserve output headroom and avoid token exhaustion, prolonged thinking was interrupted. Last coherent reasoning:',
    '"""',
    trimmed.length > 0 ? trimmed : '(reasoning truncated for budget)',
    '"""',
    ...(kbDigestLines && kbDigestLines.length > 0 ? kbDigestLines : []),
    ...(ctx?.isCoordinator === true
      ? coordinatorLines(ctx)
      : ['STOP prolonged internal monologue immediately. Do NOT summarize or repeat the reasoning.',
        "Proceed directly by providing your final answer/report, or taking the next concrete action using tools in your current allowlist (prefer 'mem_search' first for KB/prior facts, then 'code_search' / 'get_repo_map' only when needed)."]),
  ];
  const anchorLine = taskAnchorLine(originalTask);
  return (anchorLine ? [anchorLine, '', ...lines] : lines).join('\n');
}

export function emitThinkingBudgetNotice(
  handler: StreamHandler,
  nodeId: string,
  exhausted: boolean,
  nCtx?: number,
  tkbId?: string,
): void {
  const noticeStreamId = crypto.randomUUID() + '-thinking-budget-notice';
  handler.emitToken(nodeId, buildThinkingBudgetNoticeText(exhausted, nCtx, tkbId), noticeStreamId);
  handler.emitComplete(nodeId, 0, noticeStreamId);
}

/** SA4E-445: the thinking-budget continuation turn. */
function thinkingContinuation(
  monitors: { thinking: AssistantRepetitionMonitor }, streamHandler: StreamHandler,
  nodeId: string, turnStart: number, streamId: string, originalTask?: string, ctx?: ThinkingContinuationCtx,
  nCtx?: number, kb?: ThinkingCapKbContext,
): { promptText: string; nextStreamId: string } {
  // SA4E-445: offload the FULL thinking to the Temp KB BEFORE the prompt cuts
  // it — fail-open (no sessionId / store error ⇒ digest-only, legacy anchor).
  const offload = offloadCappedThinkingToTempKb(kb ?? {});
  emitThinkingBudgetNotice(streamHandler, nodeId, false, nCtx, offload.tkbId);
  const kbLines = [...keyPointDigestLines(offload.keyPoints), ...tempKbReferenceLine(offload.tkbId)];
  return {
    promptText: buildThinkingBudgetContinuationPrompt(
      monitors.thinking.uniqueTail(500), originalTask, ctx, nCtx,
      kbLines.length > 0 ? kbLines : undefined,
    ),
    nextStreamId: crypto.randomUUID(),
  };
}

export function handleLoopContinuation(
  loopKind: StreamLoopKind,
  loopReason: LoopReason | undefined,
  monitors: { thinking: AssistantRepetitionMonitor; answer: AssistantRepetitionMonitor },
  streamHandler: StreamHandler,
  nodeId: string,
  turnStart: number,
  streamId: string,
  originalTask?: string,
  ctx?: ThinkingContinuationCtx,
  nCtx?: number,
  kb?: ThinkingCapKbContext,
): { promptText: string; nextStreamId: string } {
  streamHandler.emitComplete(nodeId, Date.now() - turnStart, streamId);
  if (loopReason === 'thinking_budget_exceeded') {
    return thinkingContinuation(monitors, streamHandler, nodeId, turnStart, streamId, originalTask, ctx, nCtx, kb);
  }
  emitLoopNotice(streamHandler, nodeId, loopKind, false);
  const anchor = (loopKind === 'thinking' ? monitors.thinking : monitors.answer).uniqueTail(500);
  return { promptText: buildLoopContinuationPrompt(loopKind, anchor, originalTask), nextStreamId: crypto.randomUUID() };
}

export function emitExhaustedNotice(
  streamHandler: StreamHandler,
  nodeId: string,
  loopKind: StreamLoopKind | undefined,
  loopReason: LoopReason | undefined,
  nCtx?: number,
): void {
  if (loopReason === 'thinking_budget_exceeded') {
    emitThinkingBudgetNotice(streamHandler, nodeId, true, nCtx);
  } else {
    emitLoopNotice(streamHandler, nodeId, loopKind ?? 'thinking', true);
  }
}
