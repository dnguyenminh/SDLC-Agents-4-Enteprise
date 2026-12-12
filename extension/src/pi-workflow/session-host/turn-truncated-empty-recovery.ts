/**
 * SA4E-445 — the recovery of a turn the model cut off BEFORE any visible text.
 *
 * LIVE EVIDENCE (E2E run `preuat-qwen16k`, 2026-12-06, model `qwen-text`):
 * the coordinator's final turn ended `stop=length` with **0 visible text** —
 * the whole output was REASONING. `extractSessionPromptError` raised
 * `PI_OUTPUT_TRUNCATED_EMPTY` INSIDE the pump ⇒ the error aborted the turn
 * BEFORE `visibleTextOf` ⇒ the deterministic fallback report (P0-A) was NEVER
 * delivered ⇒ the user got NO report (`G1=0`, `I3=VIOLATED`, `G1B` FAIL).
 *
 * THE RULE: when there is a REAL report to deliver (the worker findings), the
 * deterministic report answers instead of the bare error. When there is
 * NOTHING to deliver, the error stays LOUD (the user must know the model
 * produced nothing). A PEER turn (a worker) never takes this path.
 */
import { deliverFallbackCoordinatorReport } from './coordinator-fallback-delivery.js';
import { isOutputTruncatedEmptyError } from './prompt-error.js';
import { logger } from '../../logger.js';
import type { SessionTurnOptions, SessionTurnResult } from './types.js';
import type { TurnState } from './turn-executor-state.js';

/**
 * Deliver the deterministic report when the model produced NOTHING visible.
 *
 * @param err - The thrown turn error
 * @param state - The turn state (workspace root + tab id)
 * @param opts - The turn options (the origin decides peer vs coordinator)
 * @returns The recovered turn, or undefined (the caller rethrows the error)
 */
export async function recoverTruncatedEmptyTurn(
  err: unknown,
  state: TurnState,
  opts: SessionTurnOptions | undefined,
): Promise<SessionTurnResult | undefined> {
  if (!isOutputTruncatedEmptyError(err)) return undefined;
  if (opts?.turnOrigin === 'peer') return undefined;
  const { workspaceRoot, tabId } = state;
  if (!workspaceRoot || !tabId) return undefined;
  const delivered = await deliverFallbackCoordinatorReport(workspaceRoot, tabId);
  if (!delivered) return undefined;
  logger.warn('[SessionHost] the model produced no visible text — the deterministic report answers', { tabId });
  return {
    text: delivered,
    finalStepText: delivered,
    toolCalls: [],
    sessionFile: state.getFile(),
    stopReason: 'length',
  };
}
