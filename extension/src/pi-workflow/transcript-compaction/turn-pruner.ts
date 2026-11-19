/**
 * SA4E-411 DEFECT-LIVE-04 — Stage 2 turn-pair pruning fallback.
 * Runs after Stage 1 tool-result eviction when historyTokens still exceeds
 * historyBudgetTokens (e.g., long user/assistant prose turns). Drops oldest
 * atomic turns/units without orphaning toolResults or breaking role alternation.
 */
import type { Message } from '@earendil-works/pi-ai';
import { estimateWireTokens } from '../../pi-agent/prompt-compressor.js';
import { groupToolUnits } from './compaction-walk.js';
import { flattenContent, isPinnedSystem } from './messages.js';

export const COMPACTED_TURNS_MARKER = '[earlier turns compacted]';
const SCRATCHPAD_RE = /<scratchpad>[\s\S]*?<\/scratchpad>/i;

export interface TurnPruneOptions {
  estimateTokens?: (text: string) => number;
  protectedToolCallIds?: ReadonlySet<string>;
}

export interface TurnPruneResult {
  messages: Message[];
  prunedCount: number;
  tokensAfter: number;
}

interface TaggedUnit {
  messages: Message[];
  tokens: number;
  isUser: boolean;
  softProtected: boolean;
}

function measureMsg(msg: Message, tokenFn: (t: string) => number): number {
  return tokenFn(flattenContent((msg as { content?: unknown }).content));
}

function unitHasScratchpad(unit: ReadonlyArray<Message>): boolean {
  return unit.some((m) => (m as { role?: string }).role === 'assistant' && SCRATCHPAD_RE.test(flattenContent((m as { content?: unknown }).content)));
}

function unitHasProtectedEvidence(unit: ReadonlyArray<Message>, ids?: ReadonlySet<string>): boolean {
  if (!ids || ids.size === 0) return false;
  return unit.some((m) => {
    const t = m as { role?: string; toolCallId?: unknown };
    return t.role === 'toolResult' && typeof t.toolCallId === 'string' && ids.has(t.toolCallId);
  });
}

function buildTurns(nonSystem: ReadonlyArray<Message>, tokenFn: (t: string) => number, protectedIds?: ReadonlySet<string>): TaggedUnit[][] {
  const rawUnits = groupToolUnits(nonSystem);
  let latestSpIdx = -1;
  for (let i = rawUnits.length - 1; i >= 0; i--) {
    if (unitHasScratchpad(rawUnits[i])) { latestSpIdx = i; break; }
  }
  const turns: TaggedUnit[][] = [];
  for (let i = 0; i < rawUnits.length; i++) {
    const msgs = rawUnits[i];
    const isUser = (msgs[0] as { role?: string }).role === 'user';
    const tagged: TaggedUnit = {
      messages: msgs,
      tokens: msgs.reduce((s, m) => s + measureMsg(m, tokenFn), 0),
      isUser,
      softProtected: i === latestSpIdx || unitHasProtectedEvidence(msgs, protectedIds),
    };
    if (isUser || turns.length === 0) turns.push([tagged]);
    else turns[turns.length - 1].push(tagged);
  }
  return turns;
}

function sumTurns(turns: ReadonlyArray<ReadonlyArray<TaggedUnit>>): number {
  let total = 0;
  for (const turn of turns) for (const u of turn) total += u.tokens;
  return total;
}

function dropOlderTurns(turns: TaggedUnit[][], target: number, respectSoft: boolean): number {
  let pruned = 0;
  while (turns.length > 1 && sumTurns(turns) > target) {
    const idx = turns.findIndex((t, i) => i < turns.length - 1 && (!respectSoft || !t.some((u) => u.softProtected)));
    if (idx === -1) break;
    pruned += turns.splice(idx, 1)[0].reduce((s, u) => s + u.messages.length, 0);
  }
  return pruned;
}

function dropMiddleUnits(turns: TaggedUnit[][], target: number, respectSoft: boolean): number {
  let pruned = 0;
  while (sumTurns(turns) > target) {
    const hit = findDroppableMiddleUnit(turns, respectSoft);
    if (!hit) break;
    const [tIdx, uIdx] = hit;
    pruned += turns[tIdx].splice(uIdx, 1)[0].messages.length;
  }
  return pruned;
}

function findDroppableMiddleUnit(turns: TaggedUnit[][], respectSoft: boolean): [number, number] | null {
  for (let tIdx = 0; tIdx < turns.length; tIdx++) {
    const turn = turns[tIdx];
    const nonUserIndices = turn.map((u, i) => (u.isUser ? -1 : i)).filter((i) => i >= 0);
    if (nonUserIndices.length <= 1) continue;
    const isLastTurn = tIdx === turns.length - 1;
    const lastNonUser = nonUserIndices[nonUserIndices.length - 1];
    for (const uIdx of nonUserIndices) {
      if (isLastTurn && uIdx === lastNonUser) continue;
      if (respectSoft && turn[uIdx].softProtected) continue;
      return [tIdx, uIdx];
    }
  }
  return null;
}

function prependMarkerToMessage(msg: Message): Message {
  const c = (msg as { content?: unknown }).content;
  if (typeof c === 'string') {
    if (c.startsWith(COMPACTED_TURNS_MARKER)) return msg;
    return { ...msg, content: `${COMPACTED_TURNS_MARKER}\n\n${c}` } as Message;
  }
  if (Array.isArray(c)) {
    const firstText = (c[0] as { type?: string; text?: string } | undefined)?.text ?? '';
    if (firstText.startsWith(COMPACTED_TURNS_MARKER)) return msg;
    return { ...msg, content: [{ type: 'text', text: COMPACTED_TURNS_MARKER }, ...c] } as Message;
  }
  return msg;
}

function attachCompactedMarker(kept: Message[], budget: number, tokenFn: (t: string) => number): Message[] {
  const out = [...kept];
  const userIdx = out.findIndex((m) => (m as { role?: string }).role === 'user');
  if (userIdx >= 0) {
    const marked = prependMarkerToMessage(out[userIdx]);
    const delta = measureMsg(marked, tokenFn) - measureMsg(out[userIdx], tokenFn);
    const current = out.reduce((s, m) => s + measureMsg(m, tokenFn), 0);
    if (current + delta <= budget) out[userIdx] = marked;
    return out;
  }
  const markerMsg = { role: 'user', content: COMPACTED_TURNS_MARKER, timestamp: 0 } as Message;
  const current = out.reduce((s, m) => s + measureMsg(m, tokenFn), 0);
  if (current + measureMsg(markerMsg, tokenFn) <= budget) out.unshift(markerMsg);
  return out;
}

/** Stage 2 fallback: prunes oldest turn pairs / middle units until non-system tokens <= historyBudgetTokens. */
export function pruneOldestTurnsToFit(
  messages: ReadonlyArray<Message>,
  historyBudgetTokens: number,
  opts: TurnPruneOptions = {},
): TurnPruneResult {
  const tokenFn = opts.estimateTokens ?? estimateWireTokens;
  const systemMsgs = messages.filter(isPinnedSystem);
  const nonSystem = messages.filter((m) => !isPinnedSystem(m));
  const initialTokens = nonSystem.reduce((s, m) => s + measureMsg(m, tokenFn), 0);
  if (!Number.isFinite(historyBudgetTokens) || historyBudgetTokens <= 0 || initialTokens <= historyBudgetTokens) {
    return { messages: [...messages], prunedCount: 0, tokensAfter: initialTokens };
  }
  const turns = buildTurns(nonSystem, tokenFn, opts.protectedToolCallIds);
  const target = Math.max(0, historyBudgetTokens - tokenFn(`${COMPACTED_TURNS_MARKER}\n\n`));
  let prunedCount = dropOlderTurns(turns, target, true);
  prunedCount += dropMiddleUnits(turns, target, true);
  prunedCount += dropOlderTurns(turns, target, false);
  prunedCount += dropMiddleUnits(turns, target, false);
  let keptNonSystem = turns.flatMap((t) => t.flatMap((u) => u.messages));
  if (prunedCount > 0) keptNonSystem = attachCompactedMarker(keptNonSystem, historyBudgetTokens, tokenFn);
  const tokensAfter = keptNonSystem.reduce((s, m) => s + measureMsg(m, tokenFn), 0);
  return { messages: [...systemMsgs, ...keptNonSystem], prunedCount, tokensAfter };
}
