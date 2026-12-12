/**
 * SA4E-445 Z3 — the `submit_finding` tool (Factor 4 + Factor 9).
 *
 * The worker reports a defect through a TYPED tool call and the HOST verifies
 * it against the REAL source on disk in < 5 ms. Four deterministic checks:
 *
 *   1. the schema is valid;
 *   2. the file is inside the assigned scope, exists, and the line range is
 *      inside the file;
 *   3. the cited lines are executable code (not comment/blank) and the quoted
 *      code really appears there, ANCHORED at both ends of the range (`JJ23`);
 *   4. the declared symbol really exists in the file.
 *
 * A rejected finding returns `isError: true` with the REAL content, so the
 * model fixes it on the next call instead of shipping a fabricated line.
 *
 * SA4E-445 PHẦN 18:
 *   - `JJ23` — the quote is locked to both ends of the cited range (±2 lines)
 *     and the acceptance message no longer says "Continue" (the model read it
 *     as "keep calling tools" and died of the doom-loop guard);
 *   - `JJ32`/`JJ13` — a finding that refutes ITSELF is rejected at the source;
 *   - `N1` — the tool schema declares the SAME size limits as the Zod
 *     validator (the model could not know the 400-char quote limit).
 *
 * This file is the PUBLIC FAÇADE (kept inside the 200-line budget by splitting
 * the implementation): the verification pipeline lives in
 * `submit-finding-verify.ts`, the tool schema + result shaping in
 * `submit-finding-schema.ts`. Both are RE-EXPORTED here so every existing
 * import of this module keeps working.
 */
import type { VerifiedFindingRecord } from './models/structured-finding.js';

export const SUBMIT_FINDING_TOOL_NAME = 'submit_finding';

/** The options of the `submit_finding` tool (host-owned provenance). */
export interface SubmitFindingOptions {
  workspaceRoot: string;
  parentTabId: string;
  workerTabId: string;
  role: string;
  assignedScope?: string;
  round: number;
}

/** A rejected finding (the reason is shown to the model verbatim). */
export interface FindingRejection {
  ok: false;
  reason: string;
}

/** An accepted finding (the record is already on disk). */
export interface FindingAcceptance {
  ok: true;
  record: VerifiedFindingRecord;
  totalAccepted: number;
}

export { verifyFindingAgainstSource } from './submit-finding-verify.js';
export { buildSubmitFindingTool } from './submit-finding-schema.js';
