/**
 * SA4E-421 (Wave 6A) — Primary AgentSession context hook wiring
 * `evictToolResultsByScore` directly into the session-first LLM request path.
 *
 * Runs before every LLM call via pi-coding-agent's `context` extension event:
 * when conversation history exceeds 75% of `historyBudgetTokens`, evicts
 * stale tool results by score while exempting scratchpad-referenced evidence
 * and the newest `read_code_block`/`read` result, preserving `toolCallId`
 * tombstones in-place. Strict fail-open: never breaks an LLM request.
 */

import type { Message } from '@earendil-works/pi-ai';
import type { InlineExtension } from '@earendil-works/pi-coding-agent';
import { logger } from '../../logger.js';
import { SMALL_CONTEXT_WINDOW_THRESHOLD } from '../../pi-agent/model-router.js';
import {
  evictToolResultsByScore,
  type EvidenceCompactionResult,
  type EvidenceCompactorOptions,
} from '../transcript-compaction/evidence-compactor.js';

export const SESSION_EVICTION_EXTENSION_NAME = 'sa4e-session-evidence-eviction';
/** DEFECT-CHAT16K-08 (Layer 2): cap small-tier (<=16K) history budget so static + history < 12,288. */
export const SMALL_TIER_HISTORY_BUDGET_CAP = 2800;

export interface SessionEvictionHookOptions extends EvidenceCompactorOptions {
  historyBudgetTokens: number;
  /** Session context window (n_ctx); enables small-tier stale-usage reset (DEFECT-CHAT16K-08). */
  nCtx?: number;
  onEvicted?: (result: EvidenceCompactionResult) => void;
}

/** Layer 2 helper: caps historyBudget to 2800 when nCtx <= 16384. */
export function resolveEffectiveHistoryBudget(budget: { nCtx: number; historyBudget: number }): number {
  return budget.nCtx <= SMALL_CONTEXT_WINDOW_THRESHOLD
    ? Math.min(budget.historyBudget, SMALL_TIER_HISTORY_BUDGET_CAP)
    : budget.historyBudget;
}

/**
 * DEFECT-CHAT16K-10: Disables SDK built-in LLM auto-compaction purely in-memory
 * for small-tier sessions (<= 16K), where deterministic SA4E-421 eviction handles
 * context control in <1ms. Never calls setCompactionEnabled or writes to disk.
 */
export function disableCompactionInMemory<T extends object>(settingsManager: T): T {
  return new Proxy(settingsManager, {
    get(target, prop, receiver) {
      if (prop === 'getCompactionEnabled') return () => false;
      if (prop === 'getCompactionSettings') {
        return (...args: unknown[]) => {
          const origFn = Reflect.get(target, 'getCompactionSettings', target);
          const base = typeof origFn === 'function' ? origFn.apply(target, args) : {};
          return { ...(base && typeof base === 'object' ? base : {}), enabled: false };
        };
      }
      const value = Reflect.get(target, prop, receiver);
      return typeof value === 'function' ? value.bind(target) : value;
    },
  });
}

interface UsageLike {
  input?: number;
  output?: number;
  cacheRead?: number;
  cacheWrite?: number;
  totalTokens?: number;
}

function hasPositiveUsage(msg: Message): boolean {
  if ((msg as { role?: unknown }).role !== 'assistant') return false;
  const u = (msg as { usage?: UsageLike }).usage;
  if (!u || typeof u !== 'object') return false;
  const sum = (u.totalTokens || 0) || ((u.input || 0) + (u.output || 0) + (u.cacheRead || 0) + (u.cacheWrite || 0));
  return sum > 0;
}

function zeroUsage(): UsageLike & { cost: { input: number; output: number; cacheRead: number; cacheWrite: number; total: number } } {
  return {
    input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0,
    cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
  };
}

/**
 * DEFECT-CHAT16K-08 (Layer 1): resets stale `assistant.usage` to zero on shallow clones
 * (never mutating the original transcript) so `pi-ai`'s `estimateContextTokens` recomputes
 * from actual post-eviction messages instead of stale pre-eviction `usage.totalTokens`.
 */
export function resetAssistantUsageOnClone(
  messages: ReadonlyArray<Message>,
): { messages: Message[]; resetCount: number } {
  let resetCount = 0;
  const out = messages.map((msg) => {
    if (!hasPositiveUsage(msg)) return msg;
    resetCount++;
    return { ...msg, usage: zeroUsage() } as Message;
  });
  return { messages: out, resetCount };
}

function normalizeOptions(opts: number | SessionEvictionHookOptions): SessionEvictionHookOptions {
  return typeof opts === 'number' ? { historyBudgetTokens: opts } : opts;
}

function notifyEviction(result: EvidenceCompactionResult, opts: SessionEvictionHookOptions): void {
  const prunedCount = result.prunedCount ?? 0;
  const truncatedCount = result.truncatedCount ?? 0;
  if (result.evictedCount <= 0 && prunedCount <= 0 && truncatedCount <= 0) return;
  try {
    logger.info('PI_SESSION_EVIDENCE_EVICTED', {
      evictedCount: result.evictedCount,
      prunedCount,
      truncatedCount,
      tokensBefore: result.tokensBefore,
      tokensAfter: result.tokensAfter,
      preservedCount: result.preservedIds.length,
    });
    opts.onEvicted?.(result);
  } catch { /* telemetry must never break the LLM request */ }
}

/**
 * Pure context transform applying score-based eviction against `historyBudgetTokens`
 * and resetting stale assistant `usage` on shallow clones after eviction or on small tier.
 * Fail-open: returns the input unchanged on invalid budget or unexpected error.
 */
export function applySessionContextEviction(
  messages: ReadonlyArray<Message>,
  options: number | SessionEvictionHookOptions,
): { messages: Message[]; result?: EvidenceCompactionResult; usageResetCount?: number } {
  const opts = normalizeOptions(options);
  if (!Number.isFinite(opts.historyBudgetTokens) || opts.historyBudgetTokens <= 0 || messages.length === 0) {
    return { messages: [...messages] };
  }
  try {
    const result = evictToolResultsByScore(messages, opts.historyBudgetTokens, opts);
    notifyEviction(result, opts);
    const didCompact = result.evictedCount > 0 || (result.prunedCount ?? 0) > 0 || (result.truncatedCount ?? 0) > 0;
    const isSmallCtx = typeof opts.nCtx === 'number' && opts.nCtx > 0 && opts.nCtx <= SMALL_CONTEXT_WINDOW_THRESHOLD;
    if (!didCompact && !isSmallCtx) return { messages: result.messages, result, usageResetCount: 0 };
    const reset = resetAssistantUsageOnClone(result.messages);
    return { messages: reset.messages, result, usageResetCount: reset.resetCount };
  } catch (err) {
    logger.warn('PI_SESSION_EVIDENCE_EVICTION_FAILED', {
      error: err instanceof Error ? err.message : String(err),
    });
    return { messages: [...messages] };
  }
}

/**
 * Builds the hidden InlineExtension registered in `DefaultResourceLoader.extensionFactories`
 * so every primary `AgentSession` LLM turn runs `evictToolResultsByScore` proactively.
 */
export function createSessionEvictionExtension(
  options: number | SessionEvictionHookOptions,
): InlineExtension {
  const opts = normalizeOptions(options);
  return {
    name: SESSION_EVICTION_EXTENSION_NAME,
    hidden: true,
    factory: (pi) => {
      pi.on('context', (event) => {
        const { messages, result, usageResetCount } = applySessionContextEviction(
          event.messages as unknown as ReadonlyArray<Message>,
          opts,
        );
        const compacted = Boolean(result && (result.evictedCount > 0 || (result.prunedCount ?? 0) > 0 || (result.truncatedCount ?? 0) > 0));
        if (!compacted && !(usageResetCount && usageResetCount > 0)) return undefined;
        return { messages: messages as unknown as typeof event.messages };
      });
    },
  };
}
