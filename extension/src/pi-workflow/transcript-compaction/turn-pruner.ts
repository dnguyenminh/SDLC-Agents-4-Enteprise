/**
 * SA4E-411 DEFECT-LIVE-04 — Stage 2 turn-pair pruning fallback: runs after
 * Stage 1 tool-result eviction when historyTokens still exceeds the budget.
 * Drops oldest atomic turns/units without orphaning toolResults or breaking
 * role alternation.
 *
 * SA4E-445 BB1 — the ROOT ANCHOR (`turns[0][0]`) is pinned: it is compacted,
 * never deleted (session `75098fd8`: the coordinator forgot its plan and the
 * worker forgot its scope). One concern per file (≤200 lines/file): the drop
 * policy in turn-pruner-drop.ts, the anchor compaction in turn-pruner-anchor.ts
 * and the role repair in turn-pruner-merge.ts.
 */
import type { Message } from '@earendil-works/pi-ai';
import { estimateWireTokens } from '../../pi-agent/prompt-compressor.js';
import { groupToolUnits } from './compaction-walk.js';
import { flattenContent, isPinnedSystem } from './messages.js';
import { ANCHOR_BUDGET_RATIO, compactRootAnchor } from './turn-pruner-anchor.js';
import { dropMiddleUnits, dropOlderTurns, sumTurns } from './turn-pruner-drop.js';
import { mergeConsecutiveUserMessages } from './turn-pruner-merge.js';
import type { TaggedUnit, TurnPruneOptions, TurnPruneResult } from './turn-pruner-types.js';

export type { TurnPruneOptions, TurnPruneResult } from './turn-pruner-types.js';

export const COMPACTED_TURNS_MARKER = '[earlier turns compacted]';
const SCRATCHPAD_RE = /<scratchpad>[\s\S]*?<\/scratchpad>/i;
/**
 * Digest markers that must survive Stage 2 pruning (the Forced Turn needs them).
 * SA4E-445 Lane D (fix #2): the REAL header (`temp-kb-validator.ts:42`) is
 * `[TEMP-KB COMPACTED CONTEXT (N offloaded item(s) — …):]` — the `]` does NOT
 * follow `CONTEXT`, so the OLD pattern never matched it and `digestProtected`
 * stayed `false` (JJ28 failed at runtime). The PREFIX matches both the real
 * header and the legacy `[TEMP-KB COMPACTED CONTEXT]`; the compaction block
 * header (`worker-context-compaction-block.ts:48`) carries `Compaction·`.
 */
const DIGEST_MARKER_RE = /Compaction·|\[TEMP-KB COMPACTED CONTEXT/;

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

/** True when the unit carries a compaction digest that the Forced Turn must keep. */
function unitHasDigestMarker(unit: ReadonlyArray<Message>): boolean {
  return unit.some((m) => DIGEST_MARKER_RE.test(flattenContent((m as { content?: unknown }).content)));
}

/** Prepend a text head to a message (string | content blocks). */
function prependText(msg: Message, head: string): Message {
  const c = (msg as { content?: unknown }).content;
  if (typeof c === 'string') {
    if (c.startsWith(head)) return msg;
    return { ...msg, content: `${head}\n\n${c}` } as Message;
  }
  if (Array.isArray(c)) {
    const firstText = (c[0] as { type?: string; text?: string } | undefined)?.text ?? '';
    if (firstText.startsWith(head)) return msg;
    return { ...msg, content: [{ type: 'text', text: head }, ...c] } as Message;
  }
  return msg;
}

/** Prepend the digest marker lines that the anchor compaction LOST (JJ28): the
 * marker is what makes a unit undroppable — losing it would un-protect it. */
function withLostDigestLines(msg: Message, before: string): Message {
  const markerLines = (t: string) => t.split(/\r?\n/).filter((line) => DIGEST_MARKER_RE.test(line));
  const kept = new Set(markerLines(flattenContent((msg as { content?: unknown }).content)));
  const lost = markerLines(before).filter((line) => !kept.has(line));
  return lost.length === 0 ? msg : prependText(msg, lost.join('\n'));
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
    const tagged = tagUnit(msgs, isUser, i, latestSpIdx, tokenFn, protectedIds);
    if (isUser || turns.length === 0) turns.push([tagged]);
    else turns[turns.length - 1].push(tagged);
  }
  return turns;
}

/** Tag one atomic unit with digest protection (JJ28) + soft protection (BB1). */
function tagUnit(
  msgs: Message[],
  isUser: boolean,
  index: number,
  latestSpIdx: number,
  tokenFn: (t: string) => number,
  protectedIds?: ReadonlySet<string>,
): TaggedUnit {
  const digest = unitHasDigestMarker(msgs);
  return {
    messages: msgs,
    tokens: msgs.reduce((s, m) => s + measureMsg(m, tokenFn), 0),
    isUser,
    digestProtected: digest,
    softProtected: index === latestSpIdx || unitHasProtectedEvidence(msgs, protectedIds) || digest,
  };
}

/**
 * SA4E-445 BB1 — compact the ROOT ANCHOR when the history is still over budget.
 * The anchor is the first user message: the `[AUTO-DELEGATION]` plan of the
 * coordinator or the task brief of a worker. It is compacted (never emptied)
 * so the model keeps the task identity even when the context is tiny.
 *
 * SA4E-445 Lane D (fix #2, JJ28) — the anchor may CARRY the digest: the
 * compaction must NOT drop the digest marker and `digestProtected` must
 * follow the SURVIVING text (the flag is re-evaluated after the compaction).
 */
function shrinkRootAnchor(turns: TaggedUnit[][], target: number, historyBudgetTokens: number, tokenFn: (t: string) => number): number {
  const anchor = turns[0]?.[0];
  const first = anchor?.messages?.[0];
  if (!anchor || !first) return 0;
  if (sumTurns(turns) <= target) return 0;
  const maxTokens = Math.max(1, Math.floor(historyBudgetTokens * ANCHOR_BUDGET_RATIO));
  const compacted = compactRootAnchor(first, { maxTokens, estimateTokens: tokenFn });
  if (compacted === first) return 0;
  const before = flattenContent((first as { content?: unknown }).content);
  anchor.messages[0] = withLostDigestLines(compacted, before);
  anchor.digestProtected = unitHasDigestMarker(anchor.messages);
  anchor.tokens = anchor.messages.reduce((s, m) => s + measureMsg(m, tokenFn), 0);
  return 1;
}

/**
 * SA4E-445 BB1 — the pruning sequence: the assistant/tool units go FIRST
 * (they carry the bulk), then the old MIDDLE turns, and only the ANCHOR is
 * compacted as the last resort — the task identity is never dropped.
 */
function pruneTurns(
  turns: TaggedUnit[][], target: number, historyBudgetTokens: number, tokenFn: (t: string) => number,
): number {
  let pruned = dropMiddleUnits(turns, target, true);
  pruned += dropOlderTurns(turns, target, true);
  pruned += shrinkRootAnchor(turns, target, historyBudgetTokens, tokenFn);
  pruned += dropMiddleUnits(turns, target, false);
  pruned += dropOlderTurns(turns, target, false);
  pruned += shrinkRootAnchor(turns, target, historyBudgetTokens, tokenFn);
  return pruned;
}

function attachCompactedMarker(kept: Message[], budget: number, tokenFn: (t: string) => number): Message[] {
  const out = [...kept];
  const userIdx = out.findIndex((m) => (m as { role?: string }).role === 'user');
  if (userIdx >= 0) {
    const marked = prependText(out[userIdx], COMPACTED_TURNS_MARKER);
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
  const prunedCount = pruneTurns(turns, target, historyBudgetTokens, tokenFn);
  let keptNonSystem = mergeConsecutiveUserMessages(turns.flatMap((t) => t.flatMap((u) => u.messages)));
  if (prunedCount > 0) keptNonSystem = attachCompactedMarker(keptNonSystem, historyBudgetTokens, tokenFn);
  const tokensAfter = keptNonSystem.reduce((s, m) => s + measureMsg(m, tokenFn), 0);
  return { messages: [...systemMsgs, ...keptNonSystem], prunedCount, tokensAfter };
}
