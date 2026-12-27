/**
 * SA4E-445 — the SINGLE-FLIGHT turn chain of the session host.
 *
 * SA4E-445 (live run `preuat-qwen16k`, 2026-12-06): the coordinator's turn
 * was cut off BEFORE any visible text ⇒ `PI_OUTPUT_TRUNCATED_EMPTY` aborted
 * the turn inside the pump ⇒ the deterministic report (P0-A) was NEVER
 * delivered ⇒ the user got NO report (`G1=0`, `I3=VIOLATED`). The recovery
 * lives HERE so the chain keeps the fail-loud contract for every other error
 * and for a peer turn.
 */
import { runOwnTurn } from './turn-executor-run.js';
import { recoverTruncatedEmptyTurn, retryEmptyWithDisableThinking } from './turn-truncated-empty-recovery.js';
import { isOutputTruncatedEmptyError } from './prompt-error.js';
import type { SessionTurnOptions, SessionTurnResult } from './types.js';
import type { ToolLiveEvent } from '../pi-event-mapper.js';
import type { TurnState } from './turn-executor-state.js';
import { logger } from '../../logger.js';

/**
 * Run one turn AFTER the previous turn of the chain settled.
 *
 * @param state - The shared turn state
 * @param inFlight - The promise of the previous turn (the FIFO lock)
 * @returns The turn result
 */
export async function runTurnInChain(
  state: TurnState,
  text: string,
  onToken: ((t: string) => void) | undefined,
  onToolEvent: ((e: ToolLiveEvent) => void) | undefined,
  onThinking: ((t: string) => void) | undefined,
  opts: SessionTurnOptions | undefined,
  inFlight: Promise<unknown>,
): Promise<SessionTurnResult> {
  try { await inFlight; } catch { /* join chain even if prior turn failed */ }
  if (opts?.turnOrigin === 'peer') logger.debug('turn chain join', { turnOrigin: opts.turnOrigin });
  try {
    return await runOwnTurn(state, text, onToken, onToolEvent, onThinking, opts);
  } catch (err) {
    if (isOutputTruncatedEmptyError(err)) {
      try {
        const retried = await retryEmptyWithDisableThinking(
          state,
          opts,
          () => runOwnTurn(state, text, onToken, onToolEvent, onThinking, { ...opts, disableThinking: true }),
        );
        if (retried) return retried;
      } catch { /* fall through to deterministic recovery */ }
    }
    // SA4E-445: the model was cut off BEFORE any visible text ⇒ the
    // deterministic coordinator report answers (when there is one).
    const recovered = await recoverTruncatedEmptyTurn(err, state, opts);
    if (recovered) return recovered;
    throw err;
  }
}
