/**
 * SA4E-445 AA5 — the AUTO-CHUNK decision of ONE turn.
 *
 * LIVE EVIDENCE (session `67fda168`): the coordinator's `[AUTO-DELEGATION]`
 * prompt (3.705 chars) crossed the 1.024-token auto-chunk threshold, so
 * `turn-executor-run.ts` split it in two: Round 1 was processed in `#2` while
 * the Round-2 DEAD lines arrived in `#8`, and the chunked synthesis pass
 * ("Synthesize the following parts") ran over the coordinator's OWN preamble.
 *
 * The decision lives in its own module so it can be unit-tested without the
 * whole turn executor.
 *
 * SA4E-445 round 5 (E2E run `preuat-qwen16k-r2`, tab `ee20d4f6`): the host's
 * OWN CONTINUATION prompts were auto-chunked as well — and the chunked path
 * then sent a THIRD prompt, "Synthesize the following parts into a coherent
 * final answer:", with the coordinator's OWN finished report as its payload:
 *   - turn #1: the chunk answers were `[3122, ""]` ⇒ the finished 3.122-char
 *     report was re-sent as a prompt ⇒ the coordinator burned 4.659 reasoning
 *     chars and died `stop=length` with 0 text ⇒ THE REPORT WAS LOST;
 *   - turn #2: the synthesis prompt was 6.815 chars ⇒ `usage.input` jumped
 *     from 2.960 to 16.289 of the 16.384 window ⇒ the next turn had ONE token
 *     of output left.
 * A host CONTROL turn (a continuation / a synthesis / a peer inbound) is an
 * INSTRUCTION to the model, not a document to split ⇒ it is NEVER chunked.
 */

/** The marker of the coordinator's delegation prompt (the indivisible payload). */
export const AUTO_DELEGATION_MARKER = '[AUTO-DELEGATION]';

/**
 * The markers of a HOST CONTROL turn — the host's own instruction to the
 * model (a thinking-cap / loop continuation, a batch or synthesis review, the
 * anchor of the original task, a peer inbound). NEVER auto-chunked.
 */
export const CONTROL_TURN_MARKERS = [
  '[SYSTEM NOTE',
  '[ORIGINAL USER REQUEST',
  '--- [PEER INBOUND',
];

/** True when the prompt is a HOST CONTROL turn (never split into chunks). */
export function isControlTurn(effectiveText: string): boolean {
  const text = effectiveText ?? '';
  return CONTROL_TURN_MARKERS.some((marker) => text.includes(marker));
}

/**
 * True when the turn OPTIONS forbid the chunked path.
 *
 * - `disableThinking` — the coordinator's final continuation (the reasoning is
 *   off for that turn ⇒ it must never be split + re-synthesized);
 * - `synthesisMode` — the report-only turn (its answer IS the report).
 */
function optionsForbidChunking(opts?: { disableThinking?: boolean; synthesisMode?: boolean }): boolean {
  return opts?.disableThinking === true || opts?.synthesisMode === true;
}

/**
 * True when the turn must be split into chunks.
 *
 * @param effectiveText - the prompt the model actually receives.
 * @param shouldChunk - the budget's own verdict (the prompt is too big).
 * @param turnOriginTag - 'user' | 'peer' (a peer turn is never chunked — A1).
 * @param opts - the turn options (a synthesis / a reasoning-off turn is never chunked).
 */
export function shouldAutoChunk(
  effectiveText: string,
  shouldChunk: boolean,
  turnOriginTag: string,
  opts?: { disableThinking?: boolean; synthesisMode?: boolean },
): boolean {
  if (!shouldChunk) return false;
  // SA4E-445 A1: a PEER turn is NEVER auto-chunked (the worker work loop owns
  // the continuation rounds).
  if (turnOriginTag === 'peer') return false;
  // SA4E-445 AA5: the COORDINATOR's `[AUTO-DELEGATION]` prompt is INDIVISIBLE
  // — chunking it splits Round 1 from Round 2 and triggers a bogus
  // "Synthesize the following parts" pass over its own preamble.
  if ((effectiveText ?? '').includes(AUTO_DELEGATION_MARKER)) return false;
  // SA4E-445 round 5: the OPTIONS of a synthesis / reasoning-off turn.
  if (optionsForbidChunking(opts)) return false;
  // SA4E-445 round 5: a HOST CONTROL turn is an instruction, not a document.
  if (isControlTurn(effectiveText)) return false;
  return true;
}
