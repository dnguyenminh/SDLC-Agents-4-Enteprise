/**
 * SA4E-445 (S2) — structured trip metadata for one session turn.
 *
 * A turn stopped by a budget / token-headroom / circuit-breaker guard MUST be
 * recognizable from DATA. The display text can never be used for this:
 * `handlePromptAbort` APPENDS the ⚠️ warning AFTER whatever prose the model
 * already streamed, so a text-prefix heuristic (`text.startsWith('⚠️')`)
 * silently misses every trip that happens mid-answer — the exact defect that
 * killed the Final Synthesis turn without a report (SA4E-445 S2).
 *
 * `text` keeps carrying the human-readable warning for the chat UI (backward
 * compatible); `tripped` / `tripReason` carry the machine-readable truth.
 */

/** Which guard stopped the turn. */
export type TurnTripReason =
  | 'TOOL_BUDGET_REACHED'
  | 'TOKEN_HEADROOM_REACHED'
  | 'CIRCUIT_BREAKER';

/**
 * SA4E-445 FIX (UAT 2026-11-30) — the KIND of a guard trip.
 *
 * A BUDGET trip (TOKEN_HEADROOM / TOOL_BUDGET) is a CHECKPOINT: the run
 * pauses ON PURPOSE, the context is compacted and the agent continues with a
 * digest of what it verified. A DOOM LOOP is a FAILURE: the run must stop.
 *
 * WHY the kind matters: both kinds travelled through the SAME notification
 * path — a synthetic `circuit-breaker` tool block with `isError: true` and
 * the model-directed imperative "STOP exploring … do NOT call any more
 * tools". The webview painted that RED (✗), so the 70% context checkpoint
 * read as a CRASH to the user while the worker was in fact compacting the
 * context and delivering its report ("báo lỗi làm user bị confuse").
 */
export type TurnTripKind = 'checkpoint' | 'failure';

/** The tool-event name of a budget checkpoint (a NEUTRAL block, not an error). */
export const CONTEXT_CHECKPOINT_EVENT = 'context-checkpoint';

/** The tool-event name of a real failure (the doom-loop circuit breaker). */
export const CIRCUIT_BREAKER_EVENT = 'circuit-breaker';

/**
 * True when the trip message is a BUDGET CHECKPOINT (not a failure).
 *
 * The message is the ONLY signal the guard has at the trip site, so the
 * classification is done on the canonical prefixes (`TOOL_BUDGET_REACHED` /
 * `TOKEN_HEADROOM_REACHED`) — never on free prose.
 */
export function isCheckpointTripMessage(message: string | undefined): boolean {
  return Boolean(
    message?.startsWith('TOOL_BUDGET_REACHED') || message?.startsWith('TOKEN_HEADROOM_REACHED'),
  );
}

/**
 * True for the SYNTHETIC guard events (the checkpoint + the circuit breaker).
 *
 * They are NOT real tool calls: they must never be counted as one (the
 * tool-call counter seeds the synthesis prompt with a false premise).
 */
export function isSyntheticGuardEvent(name: string | undefined): boolean {
  return name === CIRCUIT_BREAKER_EVENT || name === CONTEXT_CHECKPOINT_EVENT;
}

/** Minimal shape shared by SessionTurnResult and the stream-loop generic. */
export interface TripResultLike {
  text?: string;
  stopReason?: string;
  tripped?: boolean;
  tripReason?: TurnTripReason;
}

/** stopReasons only the resilience guards produce (never a normal model stop). */
export function isTripStopReason(stopReason: string | undefined): boolean {
  return stopReason === 'batch-budget-reached' || stopReason === 'circuit-breaker';
}

/**
 * True when the turn was terminated by a guard.
 *
 * `tripped` is the primary signal; `stopReason` keeps legacy results and
 * hand-built test doubles classified WITHOUT consulting `text`.
 */
export function isTrippedResult(res: TripResultLike | undefined): boolean {
  if (!res) return false;
  return res.tripped === true || isTripStopReason(res.stopReason);
}

/** Classifies a repetitive-guard trip message into the structured reason. */
export function classifyTripReason(message: string | undefined): TurnTripReason {
  return message?.startsWith('TOKEN_HEADROOM_REACHED')
    ? 'TOKEN_HEADROOM_REACHED'
    : 'TOOL_BUDGET_REACHED';
}
