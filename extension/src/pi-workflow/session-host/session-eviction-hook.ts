/** Session context hook wiring and effective worker history budgets. */
import type { Message } from '@earendil-works/pi-ai';
import type { InlineExtension } from '@earendil-works/pi-coding-agent';
import { SMALL_CONTEXT_WINDOW_THRESHOLD } from '../../pi-agent/model-router.js';
import { proportionalCompactionSettings } from '../../pi-agent/proportional-budget.js';
import { usableTokensOf, type ContextBudget } from '../../pi-agent/models/ContextBudget.js';
import type { EvidenceCompactionResult, EvidenceCompactorOptions } from '../transcript-compaction/evidence-compactor.js';
import { stripHistoricalThinking } from '../transcript-compaction/thinking-stripper.js';
import { applySessionContextEviction, normalizeSessionEvictionOptions } from './session-eviction-apply.js';

export { stripHistoricalThinking };
export { applySessionContextEviction, resetAssistantUsageOnClone } from './session-eviction-apply.js';
export { memSafeThresholdTokens } from './session-eviction-apply.js';
export const SESSION_EVICTION_EXTENSION_NAME = 'sa4e-session-evidence-eviction';
export const SMALL_TIER_HISTORY_BUDGET_CAP = 5500;

/**
 * SA4E-454 dot 8.6 Muc 2 — the holder of the MEASURED static prefix of one
 * host. Created by `resolveHostGovernance` (empty), filled by the budget gate
 * (`resolveHostGate`) once the static assembly is measured — the compaction
 * proxy reads it lazily at `getCompactionSettings` time.
 */
export interface CompactionStaticTokensHolder { value?: number }

export interface SessionEvictionHookOptions extends EvidenceCompactorOptions {
  historyBudgetTokens: number;
  nCtx?: number;
  onEvicted?: (result: EvidenceCompactionResult) => void;
  sessionId?: string;
  workspaceRoot?: string;
  getExemptEvidenceIds?: () => ReadonlySet<string>;
  retainThinkingDigest?: boolean;
}

const MIN_STATIC_FLOOR = 2000;

export function resolveEffectiveHistoryBudget(
  budget: ContextBudget, isPeerWorker = false, estimatedStaticTokens?: number,
): number {
  if (!isPeerWorker) {
    return budget.nCtx <= SMALL_CONTEXT_WINDOW_THRESHOLD
      ? Math.min(budget.historyBudget, SMALL_TIER_HISTORY_BUDGET_CAP)
      : budget.historyBudget;
  }
  if (!Number.isFinite(estimatedStaticTokens)) return budget.historyBudget;
  const usable = usableTokensOf(budget);
  const maximum = Math.max(1, usable - MIN_STATIC_FLOOR);
  const minimum = Math.min(budget.historyBudget, maximum);
  const reclaimed = usable - Math.max(0, estimatedStaticTokens!);
  return Math.min(maximum, Math.max(minimum, reclaimed));
}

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

/**
 * SA4E-454 dot 8.5 Muc 1 — PROPORTIONAL compaction on a HIGH window (in-memory
 * Proxy, NEVER written to disk): `shouldCompact` fires at the 80% high-water
 * of usable and only ~15% recent tokens survive — the context really SHRINKS
 * (the SDK default `{ reserveTokens: 16384, keepRecentTokens: 20000 }` never
 * shrank a 32K window: dogfood `dfbfb54d`, 9/11 workers aborted at 35–58%).
 *
 * SA4E-454 dot 8.6 Muc 2 — `getEstimatedStaticTokens` (optional thunk) feeds
 * the MEASURED static prefix into the settings: the keep-recent window derives
 * from `usable − static` (the coordinator keeps ~2.5K recent, not 4.2K, so a
 * stale 11.2K recall result finally folds into the summary). The thunk is read
 * LAZILY at `getCompactionSettings` time — the budget gate measures the real
 * static AFTER this proxy is created.
 */
export function configureProportionalCompactionInMemory<T extends object>(
  settingsManager: T, budget: ContextBudget, getEstimatedStaticTokens?: () => number | undefined,
): T {
  return new Proxy(settingsManager, {
    get(target, prop, receiver) {
      if (prop === 'getCompactionEnabled') return () => true;
      if (prop === 'getCompactionSettings') {
        return (...args: unknown[]) => {
          const origFn = Reflect.get(target, 'getCompactionSettings', target);
          const base = typeof origFn === 'function' ? origFn.apply(target, args) : {};
          const settings = proportionalCompactionSettings(budget.nCtx, usableTokensOf(budget), getEstimatedStaticTokens?.());
          return { ...(base && typeof base === 'object' ? base : {}), ...settings };
        };
      }
      const value = Reflect.get(target, prop, receiver);
      return typeof value === 'function' ? value.bind(target) : value;
    },
  });
}

export function createSessionEvictionExtension(options: number | SessionEvictionHookOptions): InlineExtension {
  const opts = normalizeSessionEvictionOptions(options);
  return {
    name: SESSION_EVICTION_EXTENSION_NAME,
    hidden: true,
    factory: (pi) => {
      pi.on('context', (event) => {
        const applied = applySessionContextEviction(event.messages as unknown as ReadonlyArray<Message>, opts);
        const result = applied.result;
        const compacted = Boolean(result && (result.evictedCount > 0 || (result.prunedCount ?? 0) > 0 || (result.truncatedCount ?? 0) > 0))
          // SA4E-445 Vòng 2.5: the mem budget pass also changes the messages.
          || Boolean(applied.memCompactedCount && applied.memCompactedCount > 0);
        const stripped = Boolean(applied.thinkingStrippedCount && applied.thinkingStrippedCount > 0);
        const resolved = Boolean(applied.resolvedErrorsCompacted && applied.resolvedErrorsCompacted > 0);
        const usageReset = Boolean(applied.usageResetCount && applied.usageResetCount > 0);
        if (!compacted && !usageReset && !stripped && !resolved) return undefined;
        return { messages: applied.messages as unknown as typeof event.messages };
      });
    },
  };
}
