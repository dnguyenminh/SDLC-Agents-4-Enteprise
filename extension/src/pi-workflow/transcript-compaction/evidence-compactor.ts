/**
 * SA4E-421 (Wave 4) — pi-ai Message[] adapter over score-based eviction.
 * Exempts scratchpad evidence + newest read_code_block/read; evicts in-place at >75%.
 */
import type { Message } from '@earendil-works/pi-ai';
import { estimateWireTokens } from '../../pi-agent/prompt-compressor.js';
import { flattenContent, isPinnedSystem } from './messages.js';
import { batchEvict, referencedEvidenceIds, tombstoneText, type EvictionItem } from './scratchpad-eviction.js';
import { pruneOldestTurnsToFit } from './turn-pruner.js';
import { capActiveToolResultsToFit } from './active-tool-cap.js';

const IN_USE_TOOL_NAMES = new Set(['read_code_block', 'read']);
const SCRATCHPAD_BLOCK_RE = /<scratchpad>[\s\S]*?<\/scratchpad>/i;

export interface EvidenceCompactorOptions { threshold?: number; target?: number; estimateTokens?: (text: string) => number; }
export interface EvidenceCompactionResult { messages: Message[]; evictedCount: number; prunedCount?: number; truncatedCount?: number; tokensBefore: number; tokensAfter: number; preservedIds: string[]; }

function assistantTextOf(msg: Message): string {
  const c = (msg as { content?: unknown }).content;
  if (typeof c === 'string') return c;
  if (!Array.isArray(c)) return '';
  return c.map((b) => {
    const blk = b as { type?: string; text?: string; thinking?: string };
    return blk?.type === 'text' ? (blk.text ?? '') : blk?.type === 'thinking' ? (blk.thinking ?? '') : '';
  }).filter(Boolean).join('\n');
}

function findLatestScratchpadContext(messages: ReadonlyArray<Message>): { exemptIds: Set<string>; lastThought: string } {
  let lastThought = '';
  for (let i = messages.length - 1; i >= 0; i--) {
    if ((messages[i] as { role?: string }).role !== 'assistant') continue;
    const text = assistantTextOf(messages[i]);
    if (!lastThought && text) lastThought = text;
    const match = text.match(SCRATCHPAD_BLOCK_RE);
    if (match) return { exemptIds: referencedEvidenceIds(match[0]), lastThought };
  }
  return { exemptIds: new Set<string>(), lastThought };
}

function buildToolNameMap(messages: ReadonlyArray<Message>): Map<string, string> {
  const map = new Map<string, string>();
  for (const msg of messages) {
    const c = (msg as { content?: unknown }).content;
    if (!Array.isArray(c)) continue;
    for (const b of c) {
      const blk = b as { type?: string; id?: unknown; name?: unknown };
      if (blk?.type === 'toolCall' && typeof blk.id === 'string' && typeof blk.name === 'string') map.set(blk.id, blk.name);
    }
  }
  return map;
}
const toolNameOf = (msg: Message, map: ReadonlyMap<string, string>): string => {
  const m = msg as { toolName?: unknown; toolCallId?: unknown };
  return typeof m.toolName === 'string' && m.toolName ? m.toolName : (typeof m.toolCallId === 'string' ? (map.get(m.toolCallId) ?? '') : '');
};
function findNewestInUseIndex(messages: ReadonlyArray<Message>, map: ReadonlyMap<string, string>): number {
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i] as { role?: string; toolCallId?: unknown; content?: unknown };
    if (m.role !== 'toolResult' || !IN_USE_TOOL_NAMES.has(toolNameOf(messages[i], map))) continue;
    const id = String(m.toolCallId ?? '');
    if (id && flattenContent(m.content).trim() === tombstoneText(id)) continue;
    return i;
  }
  return -1;
}

/** DEFECT-LIVE-06: protect every toolResult after the last assistant message (unread active batch). */
function findActiveTrailingToolIndices(messages: ReadonlyArray<Message>): Set<number> {
  let lastAssistantIdx = -1;
  for (let i = messages.length - 1; i >= 0; i--) {
    if ((messages[i] as { role?: string }).role === 'assistant') { lastAssistantIdx = i; break; }
  }
  const active = new Set<number>();
  if (lastAssistantIdx < 0) return active;
  for (let i = lastAssistantIdx + 1; i < messages.length; i++) {
    if ((messages[i] as { role?: string }).role === 'toolResult') active.add(i);
  }
  return active;
}

function extractResultEvidenceIds(msg: Message, flatText: string): string[] {
  const ids = referencedEvidenceIds(flatText);
  const m = msg as { evidenceIds?: unknown; details?: { evidenceIds?: unknown; resultId?: unknown } };
  for (const list of [m.evidenceIds, m.details?.evidenceIds]) {
    if (Array.isArray(list)) list.forEach((x) => { if (typeof x === 'string' && x) ids.add(x); });
  }
  if (typeof m.details?.resultId === 'string' && m.details.resultId) ids.add(m.details.resultId);
  return [...ids];
}

function computeTurnIndices(messages: ReadonlyArray<Message>): { turns: number[]; maxTurn: number } {
  const turns: number[] = new Array(messages.length).fill(0);
  let turn = 0, seenAny = false;
  for (let i = 0; i < messages.length; i++) {
    const role = (messages[i] as { role?: string }).role;
    if (role === 'system') continue;
    if (seenAny && (role === 'user' || role === 'assistant')) turn++;
    seenAny = true;
    turns[i] = turn;
  }
  return { turns, maxTurn: turn };
}

function toEvictionItem(
  msg: Message, idx: number, ageTurns: number, inUse: boolean, lastThought: string, tokenFn: (t: string) => number
): EvictionItem {
  const m = msg as { role?: string; toolCallId?: unknown; content?: unknown };
  const flat = flattenContent(m.content);
  const role: EvictionItem['role'] = m.role === 'toolResult' ? 'tool' : m.role === 'assistant' ? 'assistant' : 'user';
  const toolCallId = role === 'tool' ? String(m.toolCallId ?? `tool-${idx}`) : `msg-${idx}`;
  const evidenceIds = role === 'tool' ? extractResultEvidenceIds(msg, flat) : undefined;
  const evicted = role === 'tool' && flat.trim() === tombstoneText(toolCallId);
  const referencedInLastThought = role === 'tool' && !!lastThought && ((evidenceIds ?? []).some((id) => lastThought.includes(id)) || lastThought.includes(toolCallId));
  return { toolCallId, role, content: flat, tokenCount: tokenFn(flat), ageTurns, evidenceIds, referencedInLastThought, inUse, evicted };
}

function applyTombstones(messages: ReadonlyArray<Message>, items: EvictionItem[], evictedItems: EvictionItem[], origIndices: number[]): Message[] {
  const out: Message[] = [...messages];
  for (let k = 0; k < items.length; k++) {
    if (!evictedItems[k].evicted || items[k].evicted) continue;
    const orig = out[origIndices[k]];
    const tomb = tombstoneText(items[k].toolCallId);
    out[origIndices[k]] = { ...orig, content: typeof (orig as { content?: unknown }).content === 'string' ? tomb : [{ type: 'text', text: tomb }] } as Message;
  }
  return out;
}

/** True when transcript uses scratchpad/evidence/read_code_block 16K protocol. */
export function hasScratchpadOrEvidence(messages: ReadonlyArray<Message>): boolean {
  const toolMap = buildToolNameMap(messages);
  for (const msg of messages) {
    const role = (msg as { role?: string }).role;
    if (role === 'assistant' && SCRATCHPAD_BLOCK_RE.test(assistantTextOf(msg))) return true;
    if (role === 'toolResult' && (toolNameOf(msg, toolMap) === 'read_code_block' || extractResultEvidenceIds(msg, flattenContent((msg as { content?: unknown }).content)).length > 0)) return true;
  }
  return false;
}

/** Score-based in-place eviction over pi-ai transcript messages (non-mutating). */
export function evictToolResultsByScore(messages: ReadonlyArray<Message>, historyBudgetTokens: number, opts: EvidenceCompactorOptions = {}): EvidenceCompactionResult {
  const tokenFn = opts.estimateTokens ?? estimateWireTokens;
  const { exemptIds, lastThought } = findLatestScratchpadContext(messages);
  const inUseIdx = findNewestInUseIndex(messages, buildToolNameMap(messages));
  const activeTrailing = findActiveTrailingToolIndices(messages);
  const { turns, maxTurn } = computeTurnIndices(messages);
  const items: EvictionItem[] = [], origIndices: number[] = [];
  for (let i = 0; i < messages.length; i++) {
    if (isPinnedSystem(messages[i])) continue;
    origIndices.push(i);
    const inUse = i === inUseIdx || activeTrailing.has(i);
    items.push(toEvictionItem(messages[i], i, maxTurn - turns[i], inUse, lastThought, tokenFn));
  }
  const res = batchEvict(items, historyBudgetTokens, { threshold: opts.threshold, target: opts.target, exemptEvidenceIds: exemptIds, estimateTokens: tokenFn });
  const exemptSet = new Set(res.exemptedToolCallIds);
  const preservedIds = [...new Set(items.filter((it, k) => it.role === 'tool' && !it.evicted && !res.messages[k].evicted && exemptSet.has(it.toolCallId)).map((it) => it.toolCallId))];
  const stage1Messages = applyTombstones(messages, items, res.messages, origIndices);
  if (res.tokensAfter <= historyBudgetTokens) {
    return { messages: stage1Messages, evictedCount: res.evictedToolCallIds.length, prunedCount: 0, truncatedCount: 0, tokensBefore: res.tokensBefore, tokensAfter: res.tokensAfter, preservedIds };
  }
  const activeToolIds = [...activeTrailing].map((idx) => String((messages[idx] as { toolCallId?: unknown }).toolCallId ?? '')).filter(Boolean);
  const stage2 = pruneOldestTurnsToFit(stage1Messages, historyBudgetTokens, { estimateTokens: tokenFn, protectedToolCallIds: new Set([...preservedIds, ...activeToolIds]) });
  const stage3 = stage2.tokensAfter <= historyBudgetTokens
    ? { messages: stage2.messages, truncatedCount: 0, tokensAfter: stage2.tokensAfter }
    : capActiveToolResultsToFit(stage2.messages, historyBudgetTokens, { estimateTokens: tokenFn });
  const remainingToolIds = new Set(stage3.messages.map((m) => String((m as { toolCallId?: unknown }).toolCallId ?? '')).filter(Boolean));
  return {
    messages: stage3.messages,
    evictedCount: res.evictedToolCallIds.length,
    prunedCount: stage2.prunedCount,
    truncatedCount: stage3.truncatedCount,
    tokensBefore: res.tokensBefore,
    tokensAfter: stage3.tokensAfter,
    preservedIds: preservedIds.filter((id) => remainingToolIds.has(id)),
  };
}
