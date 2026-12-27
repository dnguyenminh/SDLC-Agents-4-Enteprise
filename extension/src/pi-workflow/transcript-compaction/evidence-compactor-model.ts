/** Message-to-eviction-item mapping and compaction result contracts. */
import type { Message } from '@earendil-works/pi-ai';
import { flattenContent } from './messages.js';
import { referencedEvidenceIds, type EvictionItem } from './scratchpad-eviction.js';

export interface EvidenceCompactorOptions {
  threshold?: number;
  target?: number;
  exemptEvidenceIds?: ReadonlySet<string>;
  estimateTokens?: (text: string) => number;
  /** SA4E-454 1B-C: context window size for dynamic eviction thresholds (hysteresis). */
  nCtx?: number;
}
export interface EvidenceCompactionResult {
  messages: Message[]; evictedCount: number; prunedCount?: number; truncatedCount?: number;
  tokensBefore: number; tokensAfter: number; preservedIds: string[];
}

const SCRATCHPAD_BLOCK_RE = /<scratchpad>[\s\S]*?<\/scratchpad>/i;
function assistantTextOf(msg: Message): string {
  const content = (msg as { content?: unknown }).content;
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';
  return content.map((value) => {
    const block = value as { type?: string; text?: string; thinking?: string };
    return block?.type === 'text' ? (block.text ?? '') : block?.type === 'thinking' ? (block.thinking ?? '') : '';
  }).filter(Boolean).join('\n');
}

export function findLatestScratchpadContext(messages: ReadonlyArray<Message>): { exemptIds: Set<string>; lastThought: string } {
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

export function buildToolNameMap(messages: ReadonlyArray<Message>): Map<string, string> {
  const map = new Map<string, string>();
  for (const msg of messages) {
    const content = (msg as { content?: unknown }).content;
    if (!Array.isArray(content)) continue;
    for (const value of content) {
      const block = value as { type?: string; id?: unknown; name?: unknown };
      if (block?.type === 'toolCall' && typeof block.id === 'string' && typeof block.name === 'string') map.set(block.id, block.name);
    }
  }
  return map;
}

export function toolNameOf(msg: Message, map: ReadonlyMap<string, string>): string {
  const value = msg as { toolName?: unknown; toolCallId?: unknown };
  if (typeof value.toolName === 'string' && value.toolName) return value.toolName;
  return typeof value.toolCallId === 'string' ? (map.get(value.toolCallId) ?? '') : '';
}

export function extractResultEvidenceIds(msg: Message, flatText: string): string[] {
  const ids = referencedEvidenceIds(flatText);
  const value = msg as { evidenceIds?: unknown; details?: { evidenceIds?: unknown; resultId?: unknown } };
  for (const list of [value.evidenceIds, value.details?.evidenceIds]) {
    if (Array.isArray(list)) list.forEach((id) => { if (typeof id === 'string' && id) ids.add(id); });
  }
  if (typeof value.details?.resultId === 'string' && value.details.resultId) ids.add(value.details.resultId);
  return [...ids];
}

export function computeTurnIndices(messages: ReadonlyArray<Message>): { turns: number[]; maxTurn: number } {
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

export function toEvictionItem(
  msg: Message, idx: number, ageTurns: number, inUse: boolean, lastThought: string,
  tokenFn: (text: string) => number,
): EvictionItem {
  const value = msg as { role?: string; toolCallId?: unknown; content?: unknown };
  const flat = flattenContent(value.content);
  const role: EvictionItem['role'] = value.role === 'toolResult' ? 'tool' : value.role === 'assistant' ? 'assistant' : 'user';
  const toolCallId = role === 'tool' ? String(value.toolCallId ?? `tool-${idx}`) : `msg-${idx}`;
  const evidenceIds = role === 'tool' ? extractResultEvidenceIds(msg, flat) : undefined;
  const evicted = role === 'tool' && flat.trim().startsWith('[evicted tool_call_id=');
  const referenced = role === 'tool' && !!lastThought &&
    ((evidenceIds ?? []).some((id) => lastThought.includes(id)) || lastThought.includes(toolCallId));
  return { toolCallId, role, content: flat, tokenCount: tokenFn(flat), ageTurns,
    evidenceIds, referencedInLastThought: referenced, inUse, evicted };
}
