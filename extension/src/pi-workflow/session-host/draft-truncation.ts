/**
 * SA4E-445 — is the assistant draft a REAL report or a TRUNCATED stub?
 *
 * THE LIVE DEFECT (E2E run #5 `4aff80cd`, the real artifacts): the
 * coordinator's turn ended with `stop=length` and a 2-character text (`"**"`).
 * The host only treated an EMPTY draft as "no report" (`trim() === 0`), so the
 * stub went through the NORMAL path: the host appended the verified findings
 * to it and persisted the result as `source: "coordinator-report"`. The
 * scorecard then measured `G1=100` / `I3=OK` and the Pre-UAT gate said READY
 * FOR USER UAT although the coordinator itself DIED mid-report — the user only
 * ever saw the host-patched appendix.
 *
 * THE RULE
 * A draft that carries fewer than `MIN_DRAFT_ALNUM_CHARS` alphanumeric
 * characters carries no information: the model was cut off (`stop=length`)
 * or emitted only markdown decoration (`"**"`, `"---"`, `"#"`, `"..."`).
 * Such a draft is NOT a report ⇒ the host must deliver the DETERMINISTIC
 * fallback report (built from the verified findings of the session) instead.
 *
 * WHY alphanumeric and not `trim().length`: the punctuation IS what the
 * truncated model leaves behind — counting it would keep the defect alive.
 *
 * THE DEAD-STOP SIGNAL (why the count alone is NOT enough)
 * The count alone would ALSO swallow a short but COMPLETE answer (the
 * production contract of `AC8`: the coordinator replied `"Báo cáo cuối."` and
 * the host must deliver THAT text, not the fallback). The precise signal of a
 * cut answer is the terminal `stopReason` of the turn:
 *   - the turn DIED (`length` / `aborted` / `error`) ⇒ whatever it left is a
 *     FRAGMENT ⇒ truncated;
 *   - the turn ended normally ⇒ a draft with no word at all is a pure
 *     markdown stub (`"**"`, `"---"`, `"#"`, `"..."`) ⇒ truncated; a draft
 *     that carries real words is a (short) answer ⇒ kept.
 */
import { logger } from '../../logger.js';
import { isDeadStop } from './coordinator-report-channel.js';

/** The minimum count of alphanumeric characters a real report has. */
const MIN_DRAFT_ALNUM_CHARS = 40;

/** True when the draft carries at least one word (a run of 2+ letters). */
function hasWord(alnum: string): boolean {
  return /\p{L}{2,}/u.test(alnum);
}

/**
 * True when the draft is EMPTY or TRUNCATED (it carries no information).
 *
 * @param raw - The assistant text of the turn (the raw draft)
 * @param stopReason - The terminal stop reason of the turn (`length` = cut)
 */
export function isTruncatedOrEmptyDraft(raw: string, stopReason?: string): boolean {
  const text = raw ?? '';
  if (text.trim().length === 0) return true;
  const alnum = text.replace(/[^\p{L}\p{N}]/gu, '');
  if (alnum.length >= MIN_DRAFT_ALNUM_CHARS) return false;
  if (stopReason && isDeadStop(stopReason)) {
    logger.warn('[DraftTruncation] the turn was cut — the draft is a fragment', {
      stopReason, alnumChars: alnum.length,
    });
    return true;
  }
  return !hasWord(alnum);
}
