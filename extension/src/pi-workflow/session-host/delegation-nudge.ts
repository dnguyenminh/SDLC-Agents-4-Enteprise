/**
 * SA4E-445 — Delegation nudge for SMALL-tier models.
 *
 * Small models (16K) often ignore long persona instructions and try to do the
 * whole task alone. Instead of a long prompt, we inject a SHORT, imperative
 * nudge at two decision points:
 *   1. peer_list result — when no peers exist, tell the model to SPAWN workers.
 *   2. turn start — when the task is large, remind it to delegate.
 *
 * This is model-agnostic: it does not depend on the model's context length or
 * its ability to follow a long system prompt.
 */
import type { SessionTier } from './types.js';

/** Keywords that indicate a large, multi-area task (review / audit / team). */
const LARGE_TASK_RE =
  /\b(review|audit|phối hợp|toàn bộ|tìm lỗi|multi[- ]?area|team|project|toàn dự án)\b/i;

/** True when the user request looks like a large, multi-area task. */
export function isLargeTask(text: string): boolean {
  return LARGE_TASK_RE.test(text ?? '');
}

/**
 * Short delegation nudge for small-tier turns. Returns undefined when the tier
 * is not small (large models follow the full persona).
 */
export function buildDelegationNudge(tier: SessionTier): string | undefined {
  if (tier !== 'small') return undefined;
  return (
    '[PLANNING NUDGE — small context] This is a large task. Do NOT do it alone, and do NOT forward the whole request to one worker. ' +
    'PLAN FIRST: break it into NARROW sub-tasks — each a specific module/directory (e.g. "review backend/src/rag", ' +
    '"review extension/src/config"), reviewable in a few tool calls. ' +
    'Then spawn ONE worker per sub-task via peer_spawn_parallel (task = that narrow sub-task, NOT the whole request). ' +
    'Workers open as visible tabs. Then synthesize their findings. Keep the final report short.'
  );
}

/** Marker the auto-delegator appends when it already spawned workers this turn. */
export const AUTO_DELEGATION_MARKER = '[AUTO-DELEGATION]';

/**
 * Nudge decision at turn start. Suppressed when auto-delegation already ran this
 * turn (the injected summary ends with the worker findings + the verify
 * directive) — a "spawn workers NOW" nudge would contradict it and re-trigger
 * a wasted review.
 */
export function buildTurnStartNudge(text: string, tier: SessionTier): string | undefined {
  if (text.includes(AUTO_DELEGATION_MARKER)) return undefined;
  return isLargeTask(text) ? buildDelegationNudge(tier) : undefined;
}

/** Hint appended to an empty peer_list result (at the decision point). */
export const EMPTY_PEER_LIST_HINT =
  'No other peers exist yet. PLAN FIRST: break the task into NARROW sub-tasks (by module/directory), ' +
  'then SPAWN one worker per sub-task yourself: peer_spawn_parallel (many) — task = the narrow sub-task, ' +
  'NOT the whole request. Do NOT do the whole task alone.';