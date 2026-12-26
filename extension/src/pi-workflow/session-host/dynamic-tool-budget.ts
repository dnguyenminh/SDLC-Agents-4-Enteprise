/**
 * Dynamic Tool Budget & Token Headroom Thresholds — Dual-Trigger Checkpoint Architecture.
 *
 * Scales tool budgets based on model context window (nCtx) and usable tokens,
 * replacing rigid constants with self-adapting budgets and a 70% token headroom guard.
 */
import { usableTokensOf, type ContextBudget } from '../../pi-agent/models/ContextBudget.js';
import { extractToolResultText } from '../pi-event-mapper.js';
import { logger } from '../../logger.js';
import { getOrCreateEvidenceStore } from './session-evidence-store.js';
import { captureDigestEvidence, type ToolDigestSnapshot } from './turn-tool-digest.js';
import { CONTEXT_TIER_16K, CONTEXT_TIER_32K, CONTEXT_TIER_64K, withinWindowTier } from './window-scaling-policy.js';
import type { TurnTripReason } from '../turn-trip.js';

/** The hard cap of tool calls in one turn (the guard's default when no budget hint is given). */
export const MAX_TOTAL_TOOL_CALLS_PER_TURN = 25;
/** The default tool-call budget — the per-turn cap. */
export const DEFAULT_TOOL_CALL_BUDGET = MAX_TOTAL_TOOL_CALLS_PER_TURN;
export const DEFAULT_TOKEN_HEADROOM_RATIO = 0.70;
export const DEFAULT_USABLE_TOKENS = 8750;

/**
 * SA4E-445 S3: the TOOL_BUDGET trip is a BATCH CHECKPOINT, not a stop. The old
 * text said "STOP exploring and immediately synthesize", which directly
 * contradicted the batch-continuation prompt the system sends next ("Do NOT
 * stop … continue scanning"). The model obeyed the last instruction it saw and
 * kept calling tools. This text now matches the actual control flow.
 */
export const TOOL_BUDGET_REACHED_MESSAGE =
  'TOOL_BUDGET_REACHED: Tool-call budget for this batch reached. Evidence has been saved to the Session Evidence Store — the next batch will continue with the remaining scope.';

/** TOKEN_HEADROOM is a HARD STOP: synthesize now, no more exploration. */
export const TOKEN_HEADROOM_REACHED_MESSAGE =
  'TOKEN_HEADROOM_REACHED: Token usage has reached 70% of usable context budget. STOP exploring and synthesize your final findings now — do NOT call any more tools.';

export interface RepetitiveGuardOptions {
  maxToolCalls?: number;
  budget?: ContextBudget | { usableTokens?: number; nCtx?: number };
  usableTokens?: number;
  initialTokens?: number;
  tokenHeadroomRatio?: number;
  /**
   * SA4E-445 v2.7: opt-in batch brakes (tool-call budget + token headroom).
   * Default false — production agents work without these limits (user decision).
   */
  enforceTurnBudgets?: boolean;
  sessionId?: string;
  workspaceRoot?: string;
  /** EBV: when true, the guard loads a per-session ledger and advances the verify cursor instead of tripping. */
  ebvMode?: boolean;
  /**
   * SA4E-445 reviewer fix #1 — when true, the guard RECORDS the tool results of
   * this turn into the evidence ledger. The ledger is what `filesCovered` and
   * the 25-file worker budget are computed from, so it must be written by EVERY
   * worker turn (not only by the EBV verifier). The coordinator turn keeps it
   * off: it owns no worker file budget.
   */
  recordEvidence?: boolean;
}

export function formatToolBudgetMessage(calls: number): string {
  return `TOOL_BUDGET_REACHED: You have executed ${calls} tool calls in this batch. Evidence has been saved — the next batch continues with the remaining scope.`;
}

/** Single source of truth for budget-trip messages at both event boundaries. */
export function toolBudgetTripMessage(maxCalls: number): string {
  return maxCalls === DEFAULT_TOOL_CALL_BUDGET ? TOOL_BUDGET_REACHED_MESSAGE : formatToolBudgetMessage(maxCalls);
}

function clampToolBudget(raw: number): number {
  return Math.min(150, Math.max(20, raw));
}

/** The usable-token ceiling of one nCtx tier (the tiers the budgets are calibrated for). */
function tierTokenCeiling(nCtx: number): number {
  if (withinWindowTier(nCtx, CONTEXT_TIER_16K)) return 8750;
  if (withinWindowTier(nCtx, CONTEXT_TIER_32K)) return 16000;
  if (withinWindowTier(nCtx, CONTEXT_TIER_64K)) return 28000;
  return 60000;
}

/** The tool budget of one nCtx tier (the measured tokens, capped by the tier). */
function tierBudget(budget: { nCtx: number; reserveOutput?: number; safetyMargin?: number }): number {
  const ceiling = tierTokenCeiling(budget.nCtx);
  const hasBoth = typeof budget.reserveOutput === 'number' && typeof budget.safetyMargin === 'number';
  const usable = hasBoth ? Math.min(ceiling, usableTokensOf(budget as ContextBudget)) : ceiling;
  return clampToolBudget(Math.floor(usable / 350));
}

function resolveBudgetByNCtx(
  budget: { nCtx: number; reserveOutput?: number; safetyMargin?: number }
): number {
  return tierBudget(budget);
}

/**
 * Resolves dynamic tool budget adapting across context tiers:
 * - 16K (usable ~8,000-10,000): 20 - 25 calls
 * - 32K (usable ~16,000): ~45 calls
 * - 64K (usable ~28,000-35,000): ~80 calls
 * - 128K+ (usable ~60,000+): ~150 calls
 */
export function resolveDynamicToolBudget(
  budget?: ContextBudget | { usableTokens?: number; nCtx?: number }
): number {
  if (!budget) return DEFAULT_TOOL_CALL_BUDGET;
  if ('usableTokens' in budget && typeof budget.usableTokens === 'number') {
    return clampToolBudget(Math.floor(budget.usableTokens / 350));
  }
  if (typeof budget.nCtx === 'number') {
    return resolveBudgetByNCtx({ ...budget, nCtx: budget.nCtx });
  }
  return DEFAULT_TOOL_CALL_BUDGET;
}

export function extractUsableTokens(
  budget?: ContextBudget | { usableTokens?: number; nCtx?: number }
): number {
  if (!budget) return DEFAULT_USABLE_TOKENS;
  if ('usableTokens' in budget && typeof budget.usableTokens === 'number') {
    return Math.max(1, budget.usableTokens);
  }
  if ('reserveOutput' in budget && 'safetyMargin' in budget && typeof budget.nCtx === 'number') {
    return usableTokensOf(budget as ContextBudget);
  }
  if (typeof budget.nCtx === 'number') {
    if (withinWindowTier(budget.nCtx, CONTEXT_TIER_16K)) return 8750;
    if (withinWindowTier(budget.nCtx, CONTEXT_TIER_32K)) return 16000;
    if (withinWindowTier(budget.nCtx, CONTEXT_TIER_64K)) return 28000;
    return 60000;
  }
  return DEFAULT_USABLE_TOKENS;
}

export function estimateResultTokens(result: unknown): number {
  if (result == null) return 0;
  if (typeof result === 'string') return Math.ceil(result.length / 4);
  const text = extractToolResultText(result);
  if (text) return Math.ceil(text.length / 4);
  try {
    return Math.ceil(JSON.stringify(result).length / 4);
  } catch {
    return 0;
  }
}

export function estimateStringTokens(val: unknown): number {
  if (val == null) return 0;
  if (typeof val === 'string') return Math.ceil(val.length / 4);
  try {
    return Math.ceil(JSON.stringify(val).length / 4);
  } catch {
    return 0;
  }
}

export interface BatchCheckpointMeta {
  tripMessage?: string;
  totalCalls?: number;
  usedTokens?: number;
  /** Structured trip reason — the checkpoint record keeps it machine-readable. */
  tripReason?: TurnTripReason;
  /** Bounded tool-activity digest (SA4E-445 S1-F3) — real findings, not a stub. */
  digest?: ToolDigestSnapshot;
}

/**
 * Persists the batch checkpoint (SA4E-445 S1): the trip record PLUS the real
 * tool-activity digest captured by the guard. `sessionId` MUST be the canonical
 * evidence key resolved by `resolveEvidenceSessionKey` (tab id) — the same key
 * every reader (batch / synthesis / recovery / eviction) uses.
 */
export function recordBatchCheckpointEvidence(
  sessionId?: string,
  workspaceRoot?: string,
  meta?: BatchCheckpointMeta
): void {
  if (!meta) return;
  if (!sessionId) {
    logger.warn('[SessionEvidence] batch checkpoint skipped — no evidence session key resolved');
    return;
  }
  try {
    const store = getOrCreateEvidenceStore(sessionId, workspaceRoot);
    const msg = meta.tripMessage ?? '';
    const isHeadroom = meta.tripReason === 'TOKEN_HEADROOM_REACHED' || msg.includes('TOKEN_HEADROOM_REACHED');
    store.addEvidence({
      category: 'architectural_violation',
      title: isHeadroom ? 'Batch Checkpoint: Token Headroom 70% Reached' : 'Batch Checkpoint: Tool Budget Reached',
      description: msg || 'Batch checkpoint reached',
      snippet: `tripReason=${meta.tripReason ?? 'unknown'}, toolCalls=${meta.totalCalls ?? 0}, usedTokens=${meta.usedTokens ?? 0}`,
    });
    captureDigestEvidence(store, meta.digest, meta.tripReason);
  } catch (err) {
    logger.warn('[SessionEvidence] failed to record batch checkpoint evidence', { error: String(err) });
  }
}
