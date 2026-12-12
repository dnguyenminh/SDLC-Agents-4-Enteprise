/**
 * Guardrail for thinking token budget on Small Tier (context <= 16K).
 *
 * Prevents excessive reasoning from exhausting the small context window
 * and output budget. When thinking exceeds the safe ceiling (~1,000 tokens
 * or 4,000 characters), it triggers an auto-continuation prompt directing the
 * model to stop ruminating and immediately take concrete tool actions.
 */
import * as crypto from 'node:crypto';
import type { StreamHandler } from '../../mcp/stream-handler.js';
import { SMALL_CONTEXT_WINDOW_THRESHOLD } from '../../pi-agent/model-router.js';
import type { AssistantRepetitionMonitor } from '../assistant-repetition-monitor.js';
import {
  buildLoopContinuationPrompt,
  taskAnchorLine,
  type StreamLoopKind,
} from '../stream-loop-continuation.js';
import { emitLoopNotice } from './batch-continuation-bridge.js';
import { WORKER_FINDINGS_CITATION_CONTRACT } from '../peer/findings-directive.js';

export const SMALL_TIER_MAX_THINKING_TOKENS = 1000;
export const SMALL_TIER_MAX_THINKING_CHARS = SMALL_TIER_MAX_THINKING_TOKENS * 4;

export type LoopReason = 'repetition' | 'thinking_budget_exceeded';

export interface ThinkingCapOptions {
  nCtx?: number;
  isSmallTier?: boolean;
  maxThinkingTokens?: number;
  maxThinkingChars?: number;
}

/** Determines if current model context is small tier (<= 16K). */
export function isSmallTierThinking(opts?: ThinkingCapOptions): boolean {
  if (!opts) return false;
  if (opts.isSmallTier === true) return true;
  return typeof opts.nCtx === 'number' && opts.nCtx > 0 && opts.nCtx <= SMALL_CONTEXT_WINDOW_THRESHOLD;
}

/** Resolves max thinking chars allowed before triggering budget warning. */
export function resolveMaxThinkingChars(opts?: ThinkingCapOptions): number | undefined {
  if (opts?.maxThinkingChars && opts.maxThinkingChars > 0) return opts.maxThinkingChars;
  if (opts?.maxThinkingTokens && opts.maxThinkingTokens > 0) return opts.maxThinkingTokens * 4;
  if (isSmallTierThinking(opts)) return SMALL_TIER_MAX_THINKING_CHARS;
  return undefined;
}

/** Checks whether accumulated thinking characters exceed the budget ceiling. */
export function isThinkingBudgetExceeded(accumulatedChars: number, opts?: ThinkingCapOptions): boolean {
  const max = resolveMaxThinkingChars(opts);
  return typeof max === 'number' && accumulatedChars >= max;
}

export function buildThinkingBudgetNoticeText(exhausted: boolean): string {
  return exhausted
    ? '_(⏹ Thinking token budget limit reached on small context (<= 16K); stopped here. Narrow the request and retry.)_'
    : '_(↻ Thinking token budget reached for small context — transitioning directly to tool execution…)_';
}

/** SA4E-445 X8: the anti-fabrication rule for a Coordinator's final report. */
export const STRICT_GROUNDING_RULE =
  'STRICT GROUNDING RULE: If no verified findings remain in your current context (or the recall budget is exhausted), ' +
  'you MUST report "INSUFFICIENT VERIFIED DATA" and list the uncovered scopes as GAPs. NEVER invent file paths, line ' +
  'numbers, ticket IDs (T-xxx), commands you did not run (e.g. tsc --noEmit), or dates.';

/** SA4E-445 X8: the context of the turn (coordinator vs single agent). */
export interface ThinkingContinuationCtx {
  isCoordinator?: boolean;
  recallExhausted?: boolean;
  groundedFindings?: string;
  /** JJ29: on the coordinator's LAST continuation, don't abort on thinking cap — allow the report to complete. */
  abortOnCap?: boolean;
}

/**
 * SA4E-445 X8: the FIXED anti-fabrication lines of the Coordinator's report.
 *
 * MODEL-FACING ONLY (never shown to the user): the coordinator model may
 * still use its own `worker_findings_recall` tool-call. The USER-facing
 * fallback report carries the findings itself (Lane B) — see
 * `session-host/fallback-coordinator-report.ts`.
 *
 * SA4E-445 AA7: the report language follows the ORIGINAL USER REQUEST and
 * the date comes from the session header (the coordinator invented one).
 *
 * SA4E-445 Vòng 2 (P0): the citation contract of the final report — the
 * `[CONFIRMED]` line carries its `file:line` ON THE SAME LINE (UAT
 * `6b8fcb54` r1: the citation sat on the NEXT line ⇒ scorecard `I2`
 * violated) and NO `verified:true` entry of the index is dropped (`G3`).
 */
const COORDINATOR_BASE_LINES: string[] = [
  'STOP prolonged internal monologue immediately. Do NOT summarize or repeat the reasoning.',
  STRICT_GROUNDING_RULE,
  'Write your FINAL consolidated report NOW using ONLY the worker findings you already recalled via worker_findings_recall.',
  'Write the FINAL report in the EXACT language of the ORIGINAL USER REQUEST (e.g. Vietnamese if the request is Vietnamese); use the Session date from the header and NEVER invent a date.',
  WORKER_FINDINGS_CITATION_CONTRACT,
  'Do NOT call peer_send, execute_dynamic_tool, grep, ls, find, read, or read_code_block — your role is to SYNTHESIZE, not explore.',
];

/**
 * SA4E-445 X8: the CONTEXT lines of the Coordinator (the exhausted recall
 * budget + the verified findings it may still use). Appended IN ORDER after
 * the fixed base lines.
 */
function appendGroundedLines(lines: string[], ctx: ThinkingContinuationCtx): void {
  if (ctx.recallExhausted) lines.push('The recall budget is EXHAUSTED — do NOT recall again; report INSUFFICIENT VERIFIED DATA for any scope you have no verified finding for.');
  if (ctx.groundedFindings?.trim()) lines.push(`VERIFIED FINDINGS you may use (from the session index):\n${ctx.groundedFindings.slice(0, 4000)}`);
}

/** SA4E-445 X8: the Coordinator's anti-fabrication lines. */
function coordinatorLines(ctx: ThinkingContinuationCtx): string[] {
  const lines = [...COORDINATOR_BASE_LINES];
  appendGroundedLines(lines, ctx);
  return lines;
}

export function buildThinkingBudgetContinuationPrompt(
  anchor: string,
  originalTask?: string,
  ctx?: ThinkingContinuationCtx,
): string {
  const trimmed = (anchor || '').trim();
  const lines = [
    '[SYSTEM NOTE] Your previous turn exceeded the safe thinking token budget on small context window (<= 16K).',
    'To preserve output headroom and avoid token exhaustion, prolonged thinking was interrupted. Last coherent reasoning:',
    '"""',
    trimmed.length > 0 ? trimmed : '(reasoning truncated for budget)',
    '"""',
    ...(ctx?.isCoordinator === true
      ? coordinatorLines(ctx)
      : ['STOP prolonged internal monologue immediately. Do NOT summarize or repeat the reasoning.',
        "Proceed directly by providing your final answer/report, or taking the next concrete diagnostic action on REAL source code via tools ('code_search', 'get_repo_map', 'read_code_block')."]),
  ];
  const anchorLine = taskAnchorLine(originalTask);
  return (anchorLine ? [anchorLine, '', ...lines] : lines).join('\n');
}

export function emitThinkingBudgetNotice(
  handler: StreamHandler,
  nodeId: string,
  exhausted: boolean
): void {
  const noticeStreamId = crypto.randomUUID() + '-thinking-budget-notice';
  handler.emitToken(nodeId, buildThinkingBudgetNoticeText(exhausted), noticeStreamId);
  handler.emitComplete(nodeId, 0, noticeStreamId);
}

/** SA4E-445: the thinking-budget continuation turn. */
function thinkingContinuation(
  monitors: { thinking: AssistantRepetitionMonitor }, streamHandler: StreamHandler,
  nodeId: string, turnStart: number, streamId: string, originalTask?: string, ctx?: ThinkingContinuationCtx,
): { promptText: string; nextStreamId: string } {
  emitThinkingBudgetNotice(streamHandler, nodeId, false);
  return {
    promptText: buildThinkingBudgetContinuationPrompt(monitors.thinking.uniqueTail(500), originalTask, ctx),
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
): { promptText: string; nextStreamId: string } {
  streamHandler.emitComplete(nodeId, Date.now() - turnStart, streamId);
  if (loopReason === 'thinking_budget_exceeded') {
    return thinkingContinuation(monitors, streamHandler, nodeId, turnStart, streamId, originalTask, ctx);
  }
  emitLoopNotice(streamHandler, nodeId, loopKind, false);
  const anchor = (loopKind === 'thinking' ? monitors.thinking : monitors.answer).uniqueTail(500);
  return { promptText: buildLoopContinuationPrompt(loopKind, anchor, originalTask), nextStreamId: crypto.randomUUID() };
}

export function emitExhaustedNotice(
  streamHandler: StreamHandler,
  nodeId: string,
  loopKind: StreamLoopKind | undefined,
  loopReason: LoopReason | undefined
): void {
  if (loopReason === 'thinking_budget_exceeded') {
    emitThinkingBudgetNotice(streamHandler, nodeId, true);
  } else {
    emitLoopNotice(streamHandler, nodeId, loopKind ?? 'thinking', true);
  }
}
