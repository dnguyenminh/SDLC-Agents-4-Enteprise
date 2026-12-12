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
  if (isVerifiableReply(body)) return buildVerifierSpec(spec, body);
  const brief = quoteMatchedFindingsBrief(spec, ctx);
  return brief ? buildVerifierSpec(spec, brief) : undefined;
}
