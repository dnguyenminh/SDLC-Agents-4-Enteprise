/**
 * SA4E-445 PHẦN 17 — the CAP of a stored worker report (P0-1).
 *
 * THE DEFECT (found by the PHẦN 16 review, VERIFIED on the source):
 *   `ingestWorkerFindings` cut the report at 8.000 chars **from the HEAD**
 *   (`slice(0, MAX_FINDING_CHARS)`). Two facts live at the END of a report:
 *     1. the `FINDINGS: <n>` sentinel — the report protocol REQUIRES it as the
 *        LAST line (`worker-report-protocol.ts`), so the cut deleted it and
 *        `declaredCount` became `undefined` (the PHẦN 16 `II3` scope table
 *        lost its own source);
 *     2. the CONCLUSION — the salvaged thinking fallback of `II2` L1 keeps
 *        the TAIL on purpose (the verdict is at the end of the thinking), and
 *        the head cut deleted exactly that verdict.
 *   So the head cut silently UNDID the two fixes of PHẦN 16.
 *
 * THE FIX (three rules):
 *   1. the cap is wide enough for a full peer reply (`PEER_MESSAGE_MAX_CHARS`
 *      = 16.000) — in the normal path NOTHING is cut;
 *   2. when a cut IS needed, the HEAD **and** the TAIL are kept and the cut
 *      is ANNOUNCED — a truncated report never looks like a complete one;
 *   3. the DECLARED count and the finding signals are computed on the FULL
 *      text, never on the cut text (the caller owns that).
 */
import { PEER_MESSAGE_MAX_CHARS } from './constants.js';

/** Max stored chars per worker result (one full peer reply fits). */
export const MAX_FINDING_CHARS = PEER_MESSAGE_MAX_CHARS;

/** The notice that marks a cut report (never a silent truncation). */
export function findingCutNotice(cutChars: number): string {
  return `[... ${cutChars} chars cut — the head and the tail are kept; the conclusion is at the END ...]`;
}

/**
 * Cap a worker report WITHOUT losing its conclusion.
 *
 * @param text - The full report text
 * @param maxChars - The budget (default: one full peer reply)
 * @returns The report (unchanged when it fits, head+tail when it does not)
 */
export function capFindingText(text: string, maxChars = MAX_FINDING_CHARS): string {
  if (text.length <= maxChars) return text;
  const notice = findingCutNotice(text.length - maxChars);
  const headChars = Math.floor(maxChars * 0.6);
  const tailChars = Math.max(0, maxChars - headChars - notice.length);
  const head = text.slice(0, headChars);
  const tail = tailChars > 0 ? text.slice(-tailChars) : '';
  return `${head}\n\n${notice}\n\n${tail}`;
}
