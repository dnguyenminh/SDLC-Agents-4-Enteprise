/**
 * SA4E-445 JJ32 + r23 — the verifier of a QUOTE-MATCHED scope family.
 *
 * THE BRIEF IS NEVER BUILT FROM A DEAD BODY.
 * LIVE EVIDENCE (r23, coordinator `669c4ab1`): the quote-matched path bypassed
 * the dead-report guard of `handleFindings`, so the ROUND-3 verifier was built
 * from the DEAD body of the ROUND-2 verifier (`[INCOMPLETE SYNTHESIS …]`) ⇒
 * the BRIEF carried the marker ⇒ the scorecard flagged the row "sinh nhầm
 * Verifier cho [INCOMPLETE SYNTHESIS]" ⇒ G4 = 69 %.
 *
 * When the prose is dead the brief is rebuilt from the HOST-VERIFIED findings
 * of the scope family (machine-readable, with real citations). When even
 * those are missing the scope gets NO verifier — a verifier without a claim
 * to verify is the wasted 200 s the guard exists to prevent.
 */
import { buildVerifierSpec } from './delegation-specs.js';
import { isQuoteMatchedScope, unwrapOutput } from './delegation-quote-matched.js';
import { quoteMatchedFindingsBrief } from './delegation-quote-matched-findings.js';
import { isVerifiableReply } from './delegation-verifiable-reply.js';
import { hasFileLineCitation } from './delegation-verifier-spec.js';
import type { RoundContext, WorkerSpec } from './delegation-types.js';
import type { ParallelWorkerResult } from './types.js';

/**
 * The verifier spec of a quote-matched scope (undefined = no verifier).
 *
 * @param spec - The spec of the current round (the scope FAMILY is its key)
 * @param res - The result of the current round (its reply prose)
 * @param ctx - The round context (the coordinator tab + the workspace)
 */
export function quoteMatchedVerifierSpec(
  spec: WorkerSpec,
  res: ParallelWorkerResult,
  ctx: RoundContext,
): WorkerSpec | undefined {
  if (!isQuoteMatchedScope(spec, ctx)) return undefined;
  const body = unwrapOutput(res.output ?? '').trim();
  // SA4E-454 dot 8.2 Muc 1: a finished VERIFIER never spawns another verifier.
  // A verifiable reply (even a fully-refuted "FINDINGS: 0" that read the files,
  // or a concluded prose) means the verifier finished LEGITIMATELY — respawning
  // a round-3 verifier would burn another 200 s for nothing. Only a DEAD
  // verifier ([INCOMPLETE SYNTHESIS …]) is rebuilt from the findings.
  if (spec.verifier === true && isVerifiableReply(body)) return undefined;
  // SA4E-454 dot 8.2 Muc 1 (Dogfood #3, tab 018011b5): "FINDINGS: 19" (12
  // chars, 0 citation) passed isVerifiableReply() on size alone and the
  // round-2 verifier received the BLIND brief "VERIFY these findings:
  // FINDINGS: 19" ⇒ reported FINDINGS: 0. A doer reply is only usable as the
  // verifier input when it carries a real `file:line` citation; otherwise the
  // HOST-VERIFIED findings (verified-findings.json) are the brief.
  if (isVerifiableReply(body) && hasFileLineCitation(body)) return buildVerifierSpec(spec, body);
  const brief = quoteMatchedFindingsBrief(spec, ctx);
  return brief ? buildVerifierSpec(spec, brief) : undefined;
}
