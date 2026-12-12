/**
 * SA4E-445 FIX (UAT 2026-11-30) — the CHECKPOINT notification of the budget guards.
 *
 * THE LIVE DEFECT (worker tab): the 70% context checkpoint was published
 * through the SAME path as a doom-loop failure — a synthetic `circuit-breaker`
 * tool block with `isError: true` and the model-directed imperative
 * "STOP exploring and synthesize your final findings now — do NOT call any
 * more tools". The webview painted that RED (✗ circuit-breaker) and the user
 * read it as a crash, even though the worker immediately compacted the context
 * and delivered its report.
 *
 * THE CONTRACT:
 *   - a budget checkpoint is a NEUTRAL, VISIBLE event (`context-checkpoint`,
 *     `isError: false`) whose body says what happens next (compact + summarise);
 *   - a doom loop KEEPS the red `circuit-breaker` block — that one really is a
 *     failure and the user must see it as such;
 *   - the MODEL-facing message is untouched: the guard still trips with
 *     `TOKEN_HEADROOM_REACHED: …` / `TOOL_BUDGET_REACHED: …`, so the
 *     synthesis turn keeps its directive. Only the USER-facing rendering
 *     changes — a checkpoint is not an error.
 */
import type { ToolLiveEvent } from '../pi-event-mapper.js';
import { CONTEXT_CHECKPOINT_EVENT } from '../turn-trip.js';

/** The hooks the guard needs to publish the checkpoint. */
export interface CheckpointHooks {
  onToolEvent?: (e: ToolLiveEvent) => void;
}

/** The user-facing text of a context checkpoint (friendly, no alarm). */
export function checkpointNotice(reason: string): string {
  if (reason.startsWith('TOKEN_HEADROOM')) {
    return 'Context checkpoint: the context reached 70% of the usable budget. ' +
      'The turn pauses here so the context can be compacted and the agent can report what it verified — ' +
      'this is a checkpoint, not an error.';
  }
  return 'Tool-budget checkpoint: the tool budget of this batch is used up. ' +
    'A fresh batch is starting — this is a checkpoint, not an error.';
}

/**
 * Publish the checkpoint as a NEUTRAL tool block (start + end with the SAME
 * id — an `end`-only event is dropped by the webview).
 *
 * SA4E-445 FIX (UAT 2026-11-30): `reason` is the CANONICAL reason
 * (`TOKEN_HEADROOM_REACHED` / `TOOL_BUDGET_REACHED`) — the model-facing trip
 * message (a directive for the agent) never leaks into the user-facing block.
 */
export function notifyCheckpointTrip(hooks: CheckpointHooks, reason: string): void {
  const id = `context-checkpoint-${Date.now()}`;
  try {
    hooks.onToolEvent?.({
      phase: 'start', id, name: CONTEXT_CHECKPOINT_EVENT, args: { reason },
    });
    hooks.onToolEvent?.({
      phase: 'end', id, name: CONTEXT_CHECKPOINT_EVENT, isError: false, result: checkpointNotice(reason),
    });
  } catch { /* the UI event must never break the guard */ }
}
