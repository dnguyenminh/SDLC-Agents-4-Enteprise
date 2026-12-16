/**
 * SA4E-445 PHẦN 18 (`JJ32`/`JJ33`/`R1`) — the 6-state model of a review scope.
 *
 * WHY SIX STATES
 * "The quote matched the file on disk" (what `submit_finding` proves) and
 * "the claim is true" (what a verifier round proves) are TWO DIFFERENT facts.
 * The old model had ONE label (`VERIFIED`) for both, so 0/6 findings of the
 * UAT session `b3132f4f` were published as "verified" although every one of
 * them was a false positive (see the blueprint, `JJ32`).
 *
 *   NO FINDINGS   — the scope was reviewed and the worker declared 0 findings;
 *   GAP           — the scope produced no structured finding (uncovered);
 *   UNVERIFIED    — the worker DECLARED findings but no verify round ran;
 *   QUOTE-MATCHED — the quote matched the file on disk, the CLAIM is unchecked;
 *   VERIFIED      — a verifier round CONFIRMED the claim;
 *   REFUTED       — a verifier round REJECTED the claim.
 *
 * THE ORDER IS THE CONTRACT (the user-visible precedence):
 *   verifier-clean → QUOTE-MATCHED → GAP → UNVERIFIED → NO FINDINGS.
 *
 * THE RULE LIVES HERE — ONCE. Every renderer (`scopeStatus`, the findings
 * anchor, the fallback report, the index row) asks THIS module; none of them
 * re-derives a status on its own.
 */
import type { WorkerFindingIndexEntry } from '../session-host/worker-findings-types.js';
import { readLocalBody } from '../session-host/fallback-coordinator-findings.js';
import { analyzeVerdict, isRefutedReport } from './finding-verify-verdict.js';

/** The machine-readable status of one review scope (6 states). */
export type ScopeStatus =
  | 'NO FINDINGS'
  | 'GAP'
  | 'UNVERIFIED'
  | 'QUOTE-MATCHED'
  | 'VERIFIED'
  | 'REFUTED';

/**
 * A CLEAN verifier row: stored, no error, and produced by a verifier.
 *
 * SA4E-445 vá 4 (P0, mục 2a) — the host's OWN verdict counts: a verifier the
 * host stamped `verified: false` (or marked `UNVERIFIED`) is NOT a clean
 * verifier.
 *
 * LIVE EVIDENCE (session `979fa5f4`, tab `6917cd3d`, kb `#653429`): the
 * verifier row carried `verified: false` + `[SYSTEM-CHECK UNVERIFIED — not
 * found: types.ts]` ⇒ the old rule (only `verifier === true && !error &&
 * kbId !== null`) published the scope as `VERIFIED (confirmed by verifier)`
 * although the host itself had REFUTED the citation.
 */
export function isCleanVerifier(e: WorkerFindingIndexEntry): boolean {
  if (e.verifier !== true || e.error || e.kbId === null) return false;
  if (e.verified === false) return false;
  if (e.systemCheck && /UNVERIFIED/i.test(e.systemCheck)) return false;
  return true;
}

/**
 * A verdict word in a line of the verifier report — UPPERCASE ONLY.
 *
 * SA4E-445 vá 4 (P1) — the old rule matched the tokens CASE-INSENSITIVELY:
 * the prose "Finding 1 is **REFUTED** — I confirmed via read_code_block …"
 * contains the lowercase word "confirmed" ⇒ the scope was published as
 * VERIFIED. The verdict words of a report are the UPPERCASE tokens; the prose
 * is not a verdict.
 *
 * SA4E-451 — the rule itself lives in `finding-verify-verdict.ts` (ONE
 * implementation): this module used to carry a SECOND copy of it, and the two
 * copies drifted (the local one treated any CORRECTED as a surviving claim).
 */

/**
 * The REFUTED conclusion of a verifier body.
 *
 * LIVE EVIDENCE (session `979fa5f4`, tab `4eaa896a`, kb `#653432`): the
 * verifier refuted the ONE submitted finding ("The one submitted finding is
 * **REFUTED**") but ended its report with `FINDINGS: 1` ⇒ the old rule (the
 * declared count only) stamped the scope `VERIFIED (confirmed by verifier)` —
 * the exact opposite of the verdict.
 *
 * The rule: the SHARED verdict rule decides it — a report is REFUTED when it
 * says REFUTED and leaves NO surviving claim (a CONFIRMED claim always
 * survives; a CORRECTED claim survives only when it is not a denial).
 */
function refutedByBody(entry: WorkerFindingIndexEntry): boolean {
  const body = readLocalBody(entry);
  if (!body) return false;
  return isRefutedReport(body);
}

/** The DECLARED count of a row (0 when the worker emitted no sentinel). */
function declaredOfRow(e: WorkerFindingIndexEntry): number {
  return e.declaredCount ?? 0;
}

/** The number of findings the scope DECLARED (the `FINDINGS: <n>` sentinel). */
export function declaredOf(rows: readonly WorkerFindingIndexEntry[]): number {
  return rows.reduce((n, e) => Math.max(n, declaredOfRow(e)), 0);
}

/**
 * SA4E-454 dot 8.4.1 Muc 6 — TRUE when EVERY verifier body readable on disk
 * carries NO surviving verdict card (`analyzeVerdict().surviving === 0`: no
 * [CONFIRMED], no surviving [CORRECTED]). Such a verifier only PARROTED the
 * Doer's `FINDING: …` lines (live dogfood 2026-12-16: `Bonsai-8B` re-printed
 * the hallucinated `cast.ts`/`interactions` findings — `verifiedCount = 0`,
 * 0 verdict cards — yet the scope was stamped `VERIFIED`). Entries WITHOUT a
 * readable body (in-memory unit-test fixtures) do NOT count: the legacy rule
 * stays for them.
 */
function verifiersSilentOnVerdicts(clean: readonly WorkerFindingIndexEntry[]): boolean {
  const bodies = clean.map((e) => readLocalBody(e)).filter((b): b is string => !!b && b.trim().length > 0);
  if (bodies.length === 0) return false;
  return bodies.every((body) => analyzeVerdict(body).surviving === 0);
}

/**
 * The VERDICT of the verifier round (`JJ33`).
 *
 * The verdict lives in the verifier's OWN declared count — NOT in the fact
 * that a verifier ran:
 *   - a clean verifier that declared ≥ 1 finding CONFIRMED the claim;
 *   - a clean verifier that declared 0 findings REFUTED the claims of the
 *     earlier round (which declared ≥ 1) — the scope is NOT verified;
 *   - a clean verifier with nothing to refute stays VERIFIED (the round ran).
 *
 * SA4E-445 vá 4 (P0, mục 2b) — the BODY verdict wins over the declared count:
 * a verifier that says REFUTED but ends with `FINDINGS: 1` REFUTED the scope.
 *
 * SA4E-454 dot 8.4.1 Muc 6 — a declared count is NOT a verdict either: when
 * every readable verifier body has 0 surviving cards, the round confirmed
 * NOTHING ⇒ no 'VERIFIED' (resolveScopeStatus falls through to QUOTE-MATCHED /
 * UNVERIFIED).
 *
 * @returns the verdict, or undefined when NO clean verifier exists.
 */
export function verifierVerdict(
  family: readonly WorkerFindingIndexEntry[],
): 'VERIFIED' | 'REFUTED' | undefined {
  const clean = family.filter(isCleanVerifier);
  if (clean.length === 0) return undefined;
  if (clean.some(refutedByBody)) return 'REFUTED';
  const verifierDeclared = declaredOf(clean);
  const earlierDeclared = declaredOf(family.filter((e) => !e.verifier));
  // dot 8.4.1 Muc 6: a PARROT (declared ≥ 1, ZERO surviving verdict cards in
  // every readable body) confirms NOTHING and refutes NOTHING — undefined lets
  // resolveScopeStatus fall through to QUOTE-MATCHED / UNVERIFIED (it must not
  // slip into the earlierDeclared → REFUTED branch below either).
  if (verifierDeclared >= 1 && verifiersSilentOnVerdicts(clean)) return undefined;
  if (verifierDeclared >= 1) return 'VERIFIED';
  if (earlierDeclared >= 1) return 'REFUTED';
  return 'VERIFIED';
}

/**
 * True when the family has quote-matched findings but no clean verifier.
 *
 * `submit_finding` proves the QUOTE — it never proves the CLAIM. Such a scope
 * must go through a verifier round (`JJ32`) before it may be called VERIFIED.
 */
export function isQuoteMatched(family: readonly WorkerFindingIndexEntry[]): boolean {
  return family.some((e) => (e.verifiedCount ?? 0) > 0 && e.kbId !== null);
}

/**
 * The status of a scope family — the ONE place the 6 states are decided.
 *
 * @param row - The row of the worker run (review or verify)
 * @param family - EVERY row of the scope family (review + retries + verify)
 */
export function resolveScopeStatus(
  row: WorkerFindingIndexEntry,
  family: readonly WorkerFindingIndexEntry[],
): ScopeStatus {
  const verdict = verifierVerdict(family);
  if (verdict) return verdict;
  if (isQuoteMatched(family)) return 'QUOTE-MATCHED';
  if (row.error) return 'GAP';
  if (declaredOf(family) > 0) return 'UNVERIFIED';
  if (family.some((e) => e.declaredCount === 0)) return 'NO FINDINGS';
  return 'GAP';
}
