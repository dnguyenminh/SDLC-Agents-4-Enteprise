/**
 * SA4E-445 PHẦN 19 (`KK4`) — the DEAD-REPORT guard.
 *
 * WHY THIS EXISTS
 * A DEAD worker that stopped before concluding (`[INCOMPLETE SYNTHESIS …]`)
 * is NOT a finding — it lists the files it read but never states a claim. It
 * used to fall through to `handleFindings` and spawn a VERIFIER with the brief
 * `VERIFY these findings: [INCOMPLETE SYNTHESIS …]` — 210.9 s burnt to answer
 * "no specific findings listed" (LIVE EVIDENCE, session `979fa5f4`).
 *
 * SA4E-445 r23 — the guard lives ONCE and EVERY spawn path uses it. The
 * quote-matched path (`delegation-quote-matched-spec.ts`) used to bypass it
 * and rebuilt the brief from the dead body ⇒ the marker travelled into the
 * round-3 brief ⇒ G4 = 69 %.
 */
import { hasFileLineCitation } from './delegation-verifier-spec.js';

/** The marker of a raw-monologue fallback report. */
const UNSTRUCTURED_MARKER = '[UNSTRUCTURED THINKING FALLBACK';

/** A reply of this size without a citation is speculation. */
const UNVERIFIABLE_MIN_CHARS = 2000;

/**
 * True when the reply can be VERIFIED (a real citation, no raw monologue).
 *
 * @param body - The reply text of the worker (the peer-reply envelope unwrapped)
 */
export function isVerifiableReply(body: string): boolean {
  const t = body.trimStart();
  if (t.startsWith(UNSTRUCTURED_MARKER)) return false;
  if (t.startsWith('[INCOMPLETE SYNTHESIS')) return false;
  if (hasFileLineCitation(body)) return true;
  return body.length < UNVERIFIABLE_MIN_CHARS;
}
