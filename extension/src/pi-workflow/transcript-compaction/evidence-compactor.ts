/** Score-based tool-result eviction with recent-read and active-batch protection. */
import type { Message } from '@earendil-works/pi-ai';
import { estimateWireTokens } from '../../pi-agent/prompt-compressor.js';
import { flattenContent, isPinnedSystem } from './messages.js';
import { batchEvict, tombstoneTextFor, type BatchEvictResult, type EvictionItem } from './scratchpad-eviction.js';
import { pruneOldestTurnsToFit } from './turn-pruner.js';
import { capActiveToolResultsToFit } from './active-tool-cap.js';
import {
  buildToolNameMap, computeTurnIndices, extractResultEvidenceIds, findLatestScratchpadContext,
  toEvictionItem, toolNameOf, type EvidenceCompactorOptions, type EvidenceCompactionResult,
} from './evidence-compactor-model.js';
import { toolsWithCategory } from '../session-host/tool-capability-registry.js';
import { CONTEXT_TIER_16K, withinWindowTier } from '../session-host/window-scaling-policy.js';

export type { EvidenceCompactorOptions, EvidenceCompactionResult } from './evidence-compactor-model.js';
const IN_USE_TOOL_NAMES = toolsWithCategory('evidenceInUse');
const SCRATCHPAD_BLOCK_RE = /<scratchpad>[\s\S]*?<\/scratchpad>/i;
const RECENT_READ_BUDGET_SHARE = 0.55;

function findProtectedReadIndices(
  messages: ReadonlyArray<Message>, map: ReadonlyMap<string, string>,
  tokenFn: (text: string) => number, historyBudgetTokens: number,
): Set<number> {
  const share = Math.max(1, Math.floor(historyBudgetTokens * RECENT_READ_BUDGET_SHARE));
  const protectedIdx = new Set<number>();
  let used = 0, isNewest = true;
  for (let i = messages.length - 1; i >= 0; i--) {
    const value = messages[i] as { role?: string; toolCallId?: unknown; content?: unknown };
    if (value.role !== 'toolResult' || !IN_USE_TOOL_NAMES.has(toolNameOf(messages[i], map))) continue;
    const id = String(value.toolCallId ?? '');
    if (id && flattenContent(value.content).trim().startsWith('[evicted tool_call_id=')) continue;
    const tokens = tokenFn(flattenContent(value.content));
    if (!isNewest && used + tokens > share) continue;
    isNewest = false;
    used += tokens;
    protectedIdx.add(i);
  }
  return protectedIdx;
}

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

function prepareItems(
  messages: ReadonlyArray<Message>, protectedReads: ReadonlySet<number>, activeTrailing: ReadonlySet<number>,
  lastThought: string, tokenFn: (text: string) => number,
): { items: EvictionItem[]; origIndices: number[] } {
  const { turns, maxTurn } = computeTurnIndices(messages);
  const items: EvictionItem[] = [], origIndices: number[] = [];
  for (let i = 0; i < messages.length; i++) {
    if (isPinnedSystem(messages[i])) continue;
    origIndices.push(i);
    const inUse = protectedReads.has(i) || activeTrailing.has(i);
    items.push(toEvictionItem(messages[i], i, maxTurn - turns[i], inUse, lastThought, tokenFn));
  }
  return { items, origIndices };
}

const ENOENT_RESULT_RE = /\bENOENT\b|no such file or directory|FILE_NOT_FOUND|Path not found/i;
function applyTombstones(
  messages: ReadonlyArray<Message>, items: EvictionItem[], evictedItems: EvictionItem[], origIndices: number[],
): Message[] {
  const out: Message[] = [...messages];
  for (let k = 0; k < items.length; k++) {
    if (!evictedItems[k].evicted || items[k].evicted) continue;
    const orig = out[origIndices[k]];
    const tomb = ENOENT_RESULT_RE.test(items[k].content)
      ? `[evicted tool_call_id=${items[k].toolCallId} — ERROR: ENOENT file/path does not exist; do NOT retry this path]`
      : tombstoneTextFor(items[k]);
    out[origIndices[k]] = { ...orig, content: typeof (orig as { content?: unknown }).content === 'string'
      ? tomb : [{ type: 'text', text: tomb }] } as Message;
  }
  return out;
}

function fitToHistoryBudget(
  messages: ReadonlyArray<Message>, stage1Messages: Message[], res: BatchEvictResult,
  items: EvictionItem[], activeTrailing: ReadonlySet<number>, preservedIds: string[],
  historyBudgetTokens: number, tokenFn: (text: string) => number,
): EvidenceCompactionResult {
  const base = { evictedCount: res.evictedToolCallIds.length, tokensBefore: res.tokensBefore, preservedIds };
  if (res.tokensAfter <= historyBudgetTokens) {
    return { ...base, messages: stage1Messages, prunedCount: 0, truncatedCount: 0, tokensAfter: res.tokensAfter };
  }
  const activeIds = [...activeTrailing].map((idx) => String((messages[idx] as { toolCallId?: unknown }).toolCallId ?? '')).filter(Boolean);
  const stage2 = pruneOldestTurnsToFit(stage1Messages, historyBudgetTokens, {
    estimateTokens: tokenFn, protectedToolCallIds: new Set([...preservedIds, ...activeIds]),
  });
  const stage3 = stage2.tokensAfter <= historyBudgetTokens
    ? { messages: stage2.messages, truncatedCount: 0, tokensAfter: stage2.tokensAfter }
    : capActiveToolResultsToFit(stage2.messages, historyBudgetTokens, { estimateTokens: tokenFn });
  const remaining = new Set(stage3.messages.map((m) => String((m as { toolCallId?: unknown }).toolCallId ?? '')).filter(Boolean));
  return { ...base, messages: stage3.messages, prunedCount: stage2.prunedCount,
    truncatedCount: stage3.truncatedCount, tokensAfter: stage3.tokensAfter,
    preservedIds: preservedIds.filter((id) => remaining.has(id)) };
}

/**
 * SA4E-454 1B-C eviction thresholds per window tier (hysteresis). Fail-safe:
 * an undefined / NaN / non-finite nCtx counts as the SMALL tier (≤16384).
 */
function tierThresholds(nCtx: number | undefined): { threshold: number; target: number } {
  const small = nCtx === undefined || !Number.isFinite(nCtx) || nCtx <= 0 || withinWindowTier(nCtx, CONTEXT_TIER_16K);
  // ≤16384: 75%→70% (legacy small tier); >16384: 80%→50% recovery.
  return small ? { threshold: 0.75, target: 0.7 } : { threshold: 0.8, target: 0.5 };
}

/** Stage-0 of eviction: scratchpad exemptions + protections + the ranked items. */
function prepareEvictionStage(
  messages: ReadonlyArray<Message>, opts: EvidenceCompactorOptions, historyBudgetTokens: number, tokenFn: (text: string) => number,
): { items: EvictionItem[]; origIndices: number[]; activeTrailing: ReadonlySet<number>; exempt: Set<string> } {
  const { exemptIds, lastThought } = findLatestScratchpadContext(messages);
  const exempt = new Set<string>([...exemptIds, ...(opts.exemptEvidenceIds ?? [])]);
  const protectedReads = findProtectedReadIndices(messages, buildToolNameMap(messages), tokenFn, historyBudgetTokens);
  const activeTrailing = findActiveTrailingToolIndices(messages);
  const { items, origIndices } = prepareItems(messages, protectedReads, activeTrailing, lastThought, tokenFn);
  return { items, origIndices, activeTrailing, exempt };
}

export function evictToolResultsByScore(
  messages: ReadonlyArray<Message>, historyBudgetTokens: number, opts: EvidenceCompactorOptions = {},
): EvidenceCompactionResult {
  const tokenFn = opts.estimateTokens ?? estimateWireTokens;
  const stage = prepareEvictionStage(messages, opts, historyBudgetTokens, tokenFn);
  const tier = tierThresholds(opts.nCtx);
  const res = batchEvict(stage.items, historyBudgetTokens, {
    ...opts,
    exemptEvidenceIds: stage.exempt,
    estimateTokens: tokenFn,
    threshold: opts.threshold ?? tier.threshold,
    target: opts.target ?? tier.target,
  });
  const exemptSet = new Set(res.exemptedToolCallIds);
  const preservedIds = [...new Set(stage.items.filter((item, k) =>
    item.role === 'tool' && !item.evicted && !res.messages[k].evicted && exemptSet.has(item.toolCallId),
  ).map((item) => item.toolCallId))];
  const stage1 = applyTombstones(messages, stage.items, res.messages, stage.origIndices);
  return fitToHistoryBudget(messages, stage1, res, stage.items, stage.activeTrailing, preservedIds, historyBudgetTokens, tokenFn);
}

export function hasScratchpadOrEvidence(messages: ReadonlyArray<Message>): boolean {
  const toolMap = buildToolNameMap(messages);
  for (const msg of messages) {
    const role = (msg as { role?: string }).role;
    if (role === 'assistant' && SCRATCHPAD_BLOCK_RE.test(flattenContent((msg as { content?: unknown }).content))) return true;
    const content = flattenContent((msg as { content?: unknown }).content);
    if (role === 'toolResult' && (toolNameOf(msg, toolMap) === 'read_code_block' || extractResultEvidenceIds(msg, content).length > 0)) return true;
  }
  return false;
}
