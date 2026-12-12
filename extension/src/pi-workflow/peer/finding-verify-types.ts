/**
 * SA4E-445 Bug #5 — the shared types of the system-level finding verification.
 */

/** One citation extracted from a finding and the result of checking it. */
export interface CitationCheck {
  /** `file` = the path, `symbol` = the quoted symbol, `line` = the cited range. */
  kind: 'file' | 'symbol' | 'line';
  /** The cited reference. */
  ref: string;
  /** True when the reference exists (and, for a line, fits the file). */
  found: boolean;
  /** Why the check failed (undefined = it passed). */
  reason?: string;
}

/** Result of the system-level reference check for ONE finding entry. */
export interface FindingVerification {
  /** True only when the entry cites something AND every cited reference exists. */
  verified: boolean;
  /** Every check that was run. */
  checks: CitationCheck[];
  /**
   * SA4E-445 BB6 — why the entry was REJECTED without a citation check
   * (`unstructured-fallback` = the raw thinking fallback, never a finding).
   */
  reason?: string;
  /**
   * SA4E-445 BB6 — the worker reported `FINDINGS: 0` (it checked and found
   * nothing). It is NOT a verified finding — the marker says so.
   */
  noFindings?: boolean;
}
