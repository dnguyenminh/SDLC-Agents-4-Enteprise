/**
 * SA4E-445 live `9b9af7b5` (P1) — the KEEP rule of the `verified` flag.
 *
 * THE MEASURED DEFECT: the deterministic line check failed on a PROSE quote
 * (the worker wrote an illustrative example — `(e.g. \`#a + #b + #a\`)` — next
 * to the real code it pasted in a fenced block). The row was then stamped
 * `verified: false` ⇒ the coordinator dropped the TWO findings the host had
 * already verified against the ledger (`verifiedCount: 2`) and published the
 * scope as a GAP.
 *
 * THE RULE (one place, both callers):
 *   the row KEEPS `verified: true` when
 *     - the HOST verified at least one finding (`verifiedCount > 0` — the
 *       quote was matched against the file on disk by `submit_finding`);
 *     - the report is NOT an unstructured fallback / INCOMPLETE SYNTHESIS;
 *     - the row carries NO gap (unread citations, synthesis truncated);
 *     - the only failed checks are LINE checks (a soft drift check) — a
 *       missing FILE or a missing SYMBOL still fails the row.
 *
 * A line check alone never proves the report is fake: the host's ledger
 * evidence is the stronger proof. A missing file/symbol DOES prove it.
 */
import type { FindingVerification } from './finding-verify.js';

/** True when the report declares NO findings (never a verified finding). */
function isNoFindings(verify: FindingVerification): boolean {
  return verify.noFindings === true;
}

/** True when every failed check is a LINE check (the soft drift check). */
function onlyLineFailures(verify: FindingVerification): boolean {
  if (verify.checks.length === 0) return false;
  return verify.checks.every((c) => c.found || c.kind === 'line');
}

/**
 * True when the row KEEPS `verified: true` despite a failed deterministic check.
 *
 * @param verifiedCount - The host-verified finding count (`submit_finding`)
 * @param verify - The deterministic verdict (null = no verifier ran)
 * @param gap - The gap/error of the row (undefined = clean)
 */
export function keepVerified(
  verifiedCount: number,
  verify: FindingVerification | null,
  gap: string | undefined,
): boolean {
  if (verifiedCount <= 0) return false;
  if (!verify) return false;
  if (verify.reason === 'unstructured-fallback') return false;
  if (isNoFindings(verify)) return false;
  if (gap) return false;
  return onlyLineFailures(verify);
}
