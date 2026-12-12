/**
 * SA4E-445 r25 (F1) — the SELF-CORRECTING rejection hints of `submit_finding`.
 *
 * THE LIVE DEFECT (E2E run `preuat-qwen16k-r24`, worker `34cff0e0`): the
 * worker quoted a 10-line range (594 chars) and the host replied
 *   "quoted_code must be ≤ 400 characters … quote only the 3–6 decisive lines".
 * The worker narrowed the QUOTE but kept the 10-line RANGE ⇒ the 2nd attempt
 * was rejected again ("quoted_code does not match actual lines 25-34"); the
 * 3rd attempt repeated the 1st ⇒ the doom-loop guard aborted the turn and the
 * scope shipped UNVERIFIED prose.
 *
 * THE ROOT CAUSE: neither rejection said WHAT TO CHANGE. The tool contract
 * (quote ≤ 400 chars AND the cited range must equal the quoted lines) was
 * UNSATISFIABLE unless the model already knew it had to narrow
 * `start_line`/`end_line` as well.
 *
 * THE FIX (MESSAGES ONLY — NO verification is relaxed): every rejection now
 * states the ACTION, and the mismatch rejection carries the REAL source of
 * the cited range so the model can copy a valid CONTIGUOUS excerpt in ONE
 * step instead of guessing which lines the host meant.
 */
import {
  STRUCTURED_FINDING_MAX_QUOTED_CODE_CHARS,
  type StructuredFindingInput,
} from './models/structured-finding.js';

/** The max chars of the REAL source excerpt carried by a rejection. */
export const REJECT_HINT_MAX_SOURCE_CHARS = 400;

/**
 * The rejection of a too-long `quoted_code` (`N1`).
 *
 * It states the ACTION the model missed: narrowing the quote is NOT enough —
 * the cited range must shrink with it.
 */
export function quotedCodeTooLongReason(actual: number): string {
  return `quoted_code must be ≤ ${STRUCTURED_FINDING_MAX_QUOTED_CODE_CHARS} characters (got ${actual}) — quote only the 3–6 decisive lines AND set start_line/end_line to exactly the lines you quote (the range must span exactly the quoted lines)`;
}

/** The REAL source text of the cited range (capped at ~400 chars). */
export function realSourceExcerpt(lines: readonly string[], from: number, to: number): string {
  const text = lines.slice(Math.max(0, from - 1), Math.max(0, to)).join('\n');
  if (text.length <= REJECT_HINT_MAX_SOURCE_CHARS) return text;
  return `${text.slice(0, REJECT_HINT_MAX_SOURCE_CHARS)}…`;
}

/**
 * The rejection of a quote that does not match the cited range.
 *
 * It carries the REAL source of the range (read from disk by the caller) so
 * the model can copy a CONTIGUOUS excerpt and point the range at it.
 */
export function quoteMismatchReason(lines: readonly string[], input: StructuredFindingInput): string {
  const excerpt = realSourceExcerpt(lines, input.start_line, input.end_line);
  return `REJECTED: quoted_code does not match actual lines ${input.start_line}-${input.end_line} of ${input.file_path}. Quote a CONTIGUOUS excerpt of these lines and set start_line/end_line to it:\n${excerpt}`;
}
