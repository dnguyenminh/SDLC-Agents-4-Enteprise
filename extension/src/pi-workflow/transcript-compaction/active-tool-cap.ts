/**
 * SA4E-411 DEFECT-CHAT16K-04 — Stage 3 Active Tool-Result Head+Tail Truncation.
 * Runs after Stage 1 (score eviction) and Stage 2 (turn pruning) when non-system
 * history still exceeds historyBudgetTokens (e.g., an oversized active trailing
 * `grep`/`read` toolResult). Truncates largest toolResults head+tail while
 * preserving `toolCallId` so total history tokens ALWAYS stay <= historyBudgetTokens.
 */
import type { Message } from '@earendil-works/pi-ai';
import { estimateWireTokens } from '../../pi-agent/prompt-compressor.js';
import { flattenContent, isPinnedSystem } from './messages.js';

export const ACTIVE_TOOL_TRUNCATED_MARKER =
  '\n...[truncated to fit 16K context budget — narrow your query or use read_code_block]';

const HEAD_RATIO = 0.65;
const TAIL_RATIO = 0.25;

export interface ActiveToolCapOptions {
  estimateTokens?: (text: string) => number;
}

export interface ActiveToolCapResult {
  messages: Message[];
  truncatedCount: number;
  tokensAfter: number;
}

function measureMessage(msg: Message, tokenFn: (t: string) => number): number {
  return tokenFn(flattenContent((msg as { content?: unknown }).content));
}

function sumNonSystemTokens(messages: ReadonlyArray<Message>, tokenFn: (t: string) => number): number {
  let total = 0;
  for (const m of messages) {
    if (!isPinnedSystem(m)) total += measureMessage(m, tokenFn);
  }
  return total;
}

/** SA4E-445 X1: a tool result is NEVER truncated below this floor (never ""). */
const MIN_TOOL_RESULT_TOKENS = 60;

function fitMarkerOnly(targetTokens: number, tokenFn: (t: string) => number): string {
  const text = ACTIVE_TOOL_TRUNCATED_MARKER.trim();
  if (tokenFn(text) <= targetTokens) return text;
  // SA4E-445 X1: never return an empty string for a non-empty tool result.
  return tokenFn('[truncated]') <= targetTokens ? '[truncated]' : text;
}

function shrinkPairToBudget(
  flat: string,
  headLen: number,
  tailLen: number,
  targetTokens: number,
  tokenFn: (t: string) => number,
): string {
  let h = Math.max(0, Math.min(headLen, flat.length));
  let t = Math.max(0, Math.min(tailLen, flat.length - h));
  let candidate = `${flat.slice(0, h)}${ACTIVE_TOOL_TRUNCATED_MARKER}${t > 0 ? `\n${flat.slice(flat.length - t)}` : ''}`;
  while (tokenFn(candidate) > targetTokens && (h > 0 || t > 0)) {
    h = Math.floor(h * 0.8);
    t = Math.floor(t * 0.8);
    candidate = `${flat.slice(0, h)}${ACTIVE_TOOL_TRUNCATED_MARKER}${t > 0 ? `\n${flat.slice(flat.length - t)}` : ''}`;
  }
  return tokenFn(candidate) <= targetTokens ? candidate : fitMarkerOnly(targetTokens, tokenFn);
}

/** Head (~65%) + tail (~25%) truncation guaranteed to fit <= targetTokens under tokenFn. */
export function truncateHeadTailToBudget(
  text: string,
  targetTokens: number,
  tokenFn: (t: string) => number = estimateWireTokens,
): string {
  if (tokenFn(text) <= targetTokens) return text;
  const markerTokens = tokenFn(ACTIVE_TOOL_TRUNCATED_MARKER);
  if (targetTokens <= markerTokens) return fitMarkerOnly(targetTokens, tokenFn);
  const availTokens = targetTokens - markerTokens;
  const charsPerTok = text.length / Math.max(1, tokenFn(text));
  const availChars = Math.max(0, Math.floor(availTokens * charsPerTok));
  const headLen = Math.floor(availChars * HEAD_RATIO);
  const tailLen = Math.floor(availChars * TAIL_RATIO);
  return shrinkPairToBudget(text, headLen, tailLen, targetTokens, tokenFn);
}

function replaceToolResultContent(msg: Message, text: string): Message {
  const orig = (msg as { content?: unknown }).content;
  const content = typeof orig === 'string' ? text : [{ type: 'text', text }];
  return { ...msg, content } as Message;
}

function trimBlockList(orig: unknown[], targetTokens: number, tokenFn: (t: string) => number): unknown[] {
  const fixedTokens = orig.reduce((sum: number, blk) => {
    const b = blk as { type?: string };
    return b?.type === 'text' || b?.type === 'thinking' ? sum : sum + tokenFn(flattenContent([blk]));
  }, 0);
  let left = Math.max(0, targetTokens - fixedTokens);
  return orig.map((blk) => {
    const b = blk as { type?: string; text?: string; thinking?: string };
    if (b?.type === 'text' && typeof b.text === 'string') {
      const trimmed = truncateHeadTailToBudget(b.text, left, tokenFn);
      left = Math.max(0, left - tokenFn(trimmed));
      return { ...b, text: trimmed };
    }
    if (b?.type === 'thinking' && typeof b.thinking === 'string') {
      const trimmed = truncateHeadTailToBudget(b.thinking, left, tokenFn);
      left = Math.max(0, left - tokenFn(trimmed));
      return { ...b, thinking: trimmed };
    }
    return blk;
  });
}

function replaceNonToolTextContent(msg: Message, targetTokens: number, tokenFn: (t: string) => number): Message {
  const orig = (msg as { content?: unknown }).content;
  if (typeof orig === 'string') {
    return { ...msg, content: truncateHeadTailToBudget(orig, targetTokens, tokenFn) } as Message;
  }
  if (!Array.isArray(orig)) return msg;
  return { ...msg, content: trimBlockList(orig, targetTokens, tokenFn) } as Message;
}

function sortedCandidateIndices(
  messages: ReadonlyArray<Message>,
  predicate: (m: Message) => boolean,
  tokenFn: (t: string) => number,
): number[] {
  return messages
    .map((m, idx) => ({ idx, tokens: predicate(m) ? measureMessage(m, tokenFn) : -1 }))
    .filter((entry) => entry.tokens > 0)
    .sort((a, b) => b.tokens - a.tokens)
    .map((entry) => entry.idx);
}

/** Truncate ONE message to `target` tokens; true when it actually shrank. */
function truncateOne(
  out: Message[], idx: number, target: number, tokenFn: (t: string) => number, isToolResult: boolean,
): boolean {
  const msgTok = measureMessage(out[idx], tokenFn);
  if (target >= msgTok) return false;
  const updated = isToolResult
    ? replaceToolResultContent(out[idx], truncateHeadTailToBudget(flattenContent((out[idx] as { content?: unknown }).content), target, tokenFn))
    : replaceNonToolTextContent(out[idx], target, tokenFn);
  if (measureMessage(updated, tokenFn) >= msgTok) return false;
  out[idx] = updated;
  return true;
}

/**
 * SA4E-445 X1 — proportional fair-share truncation.
 *
 * The old greedy pass dumped the WHOLE excess into the largest tool result
 * (target = 0 → ""), so a 16K coordinator lost 3 of 4 parallel recalls and
 * fabricated findings. Now every candidate keeps at least MIN_TOOL_RESULT_TOKENS
 * and the budget is shared proportionally.
 */
function truncateProportionally(
  out: Message[], indices: number[], historyBudgetTokens: number,
  tokenFn: (t: string) => number, isToolResult: boolean,
): number {
  const totalNonSys = sumNonSystemTokens(out, tokenFn);
  if (totalNonSys <= historyBudgetTokens || indices.length === 0) return 0;
  const candidateTotal = indices.reduce((s, idx) => s + measureMessage(out[idx], tokenFn), 0);
  const fixedTokens = totalNonSys - candidateTotal;
  const availBudget = Math.max(indices.length * MIN_TOOL_RESULT_TOKENS, historyBudgetTokens - fixedTokens);
  const ratio = Math.min(1, availBudget / Math.max(1, candidateTotal));
  let truncatedCount = 0;
  for (const idx of indices) {
    const target = Math.max(MIN_TOOL_RESULT_TOKENS, Math.floor(measureMessage(out[idx], tokenFn) * ratio));
    if (truncateOne(out, idx, target, tokenFn, isToolResult)) truncatedCount++;
  }
  return truncatedCount;
}

/**
 * Stage 3 fallback: truncates largest toolResults (head+tail, keeping toolCallId)
 * until total non-system tokens <= historyBudgetTokens. Falls back to trimming
 * non-tool text blocks only if toolResults alone cannot satisfy the budget.
 */
export function capActiveToolResultsToFit(
  messages: ReadonlyArray<Message>,
  historyBudgetTokens: number,
  opts: ActiveToolCapOptions = {},
): ActiveToolCapResult {
  const tokenFn = opts.estimateTokens ?? estimateWireTokens;
  const initialTokens = sumNonSystemTokens(messages, tokenFn);
  if (!Number.isFinite(historyBudgetTokens) || historyBudgetTokens <= 0 || initialTokens <= historyBudgetTokens) {
    return { messages: [...messages], truncatedCount: 0, tokensAfter: initialTokens };
  }
  const out = [...messages];
  const toolIndices = sortedCandidateIndices(out, (m) => (m as { role?: string }).role === 'toolResult', tokenFn);
  let truncatedCount = truncateProportionally(out, toolIndices, historyBudgetTokens, tokenFn, true);
  if (sumNonSystemTokens(out, tokenFn) > historyBudgetTokens) {
    const otherIndices = sortedCandidateIndices(out, (m) => !isPinnedSystem(m) && (m as { role?: string }).role !== 'toolResult', tokenFn);
    truncatedCount += truncateProportionally(out, otherIndices, historyBudgetTokens, tokenFn, false);
  }
  return { messages: out, truncatedCount, tokensAfter: sumNonSystemTokens(out, tokenFn) };
}
