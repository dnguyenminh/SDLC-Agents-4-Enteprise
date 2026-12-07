/**
 * SA4E-445 — the STORED TEXT of one worker result.
 *
 * Split out of `worker-findings-kb-ingest.ts` (the 200-line / 20-line repo
 * standard): this file owns the ledger sanitization + the JJ26 verify marker
 * + the cap — the ORDER of those three steps is the contract.
 */
import { debugError } from '../../debug-logger.js';
import { reportFilesNotInLedger } from './report-block-downgrade.js';
import { capFindingText } from './worker-findings-capping.js';
import { formatCheck, type verifyFinding } from './finding-verify.js';

/** The deterministic check result of one worker report. */
export type VerifyResult = ReturnType<typeof verifyFinding>;

/** The evidence ledger of the round (null = no ledger). */
export type LedgerEntries = Array<{ file: string; found: boolean }> | null;

/**
 * SA4E-445 Q3 — downgrade claim blocks that cite files the worker never really
 * read (per the evidence ledger) and label the unread citations in place
 * (`[SYSTEM-CHECK: not read this session]` — the worker's own text is kept).
 * Fail-open: without a ledger (or on any error) the report is stored as-is.
 */
export function sanitizeAgainstLedger(
  cleanText: string,
  ledgerEntries: LedgerEntries,
  workspaceRoot: string,
): string {
  if (!ledgerEntries) return cleanText;
  try {
    const result = reportFilesNotInLedger(cleanText, ledgerEntries, workspaceRoot);
    return result.downgraded > 0 ? result.sanitized : cleanText;
  } catch (err) {
    debugError('[WorkerFindingsKb] ledger cross-check failed — storing report as-is',
      err instanceof Error ? err : new Error(String(err)));
    return cleanText;
  }
}

/** SA4E-445 JJ26 — append the deterministic check marker to an UNVERIFIED stored report. */
export function withVerifyCheck(text: string, verify: VerifyResult | null, keep = false): string {
  if (!verify || verify.verified) return text;
  // SA4E-445 live `9b9af7b5` (P1): the row KEEPS `verified: true` (the host
  // already verified N findings) ⇒ the stored `.md` must NOT carry the
  // UNVERIFIED marker either — the two artifacts can never disagree (KK4).
  if (keep) return text;
  return `${text}\n${formatCheck(verify)}`;
}

/**
 * The stored text: the ledger-sanitized body + the JJ26 marker, capped.
 *
 * SA4E-445 Q3: the cap runs WITH the marker appended BEFORE the cap (never
 * past it) — a truncated report still carries its system-check marker.
 */
export function storedText(
  cleanText: string,
  ledgerEntries: LedgerEntries,
  workspaceRoot: string,
  verify: VerifyResult | null,
  keep: boolean,
): string {
  const sanitized = sanitizeAgainstLedger(cleanText, ledgerEntries, workspaceRoot);
  return capFindingText(withVerifyCheck(sanitized, verify, keep));
}
