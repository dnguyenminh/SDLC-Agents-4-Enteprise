/** SA4E-445 — the new (not yet stored) index row of one worker result.
 *
 * Split out of worker-findings-kb-ingest.ts (the 200-line / 20-line repo
 * standard): this file owns the index-row semantics, including the ledger
 * check for unread citations (Q3 AC#4).
 */
import type { WorkerFindingIndexEntry, WorkerFindingMeta } from '../session-host/worker-findings-types.js';
import type { IngestVerdict } from './worker-findings-ingest-verdict.js';
import { citedFilesNotInLedger } from './report-block-downgrade.js';
import { formatCheck, type FindingVerification } from './finding-verify.js';
import { keepVerified } from './worker-findings-verify-keep.js';
import { isRefutedReport } from './finding-verify-verdict.js';

/** Extract file:line citations from text (same logic as extractCitedFiles, keeps raw matches). */
export function citedFilesInText(text: string): string[] {
  const out: string[] = [];
  const re1 = /[A-Za-z0-9_./\\-]+\.[A-Za-z0-9]+:\s*\d+/g;
  const re2 = /\*\*[A-Za-z0-9_./\\-]+\.[A-Za-z0-9]+:\s*\d+\*\*/g;
  const re3 = /\[[A-Za-z0-9_./\\-]+\.[A-Za-z0-9]+:\s*\d+\]/g;
  let m: RegExpExecArray | null;
  while ((m = re1.exec(text)) !== null) out.push(m[0]);
  while ((m = re2.exec(text)) !== null) out.push(m[0].replace(/(\*\*)/g, ''));
  while ((m = re3.exec(text)) !== null) out.push(m[0].replace(/[\[\]]/g, ''));
  return out;
}

/** SA4E-445 Q3 AC#4: the unread cited files for one worker text (empty when no ledger). */
export function citedUnreadFor(
  text: string,
  ledgerEntries: Array<{ file: string; found: boolean }> | null,
): string[] {
  if (!ledgerEntries) return [];
  // Strip the :line suffix here (citedFilesInText keeps raw matches) so the
  // comparison with the ledger's bare file paths actually matches.
  const cited = citedFilesInText(text).map((c) => c.replace(/:\s*\d+$/, ''));
  const result = citedFilesNotInLedger(cited, ledgerEntries);
  return result.unread;
}

/** SA4E-445 K1 AC#2: the prefix of the deterministic incomplete-synthesis report (lane A). */
export const INCOMPLETE_SYNTHESIS_PREFIX = '[INCOMPLETE SYNTHESIS';

/** Count the files of the `FILES READ (verified on disk): … (N files)` line. */
function countFilesReadLine(text: string): number {
  const m = /\((\d+)\s+files?\)/.exec(text);
  if (m) return Number(m[1]!);
  const line = text.split('\n').find((l) => l.startsWith('FILES READ')) ?? '';
  const list = line.slice(line.indexOf(':') + 1);
  return list.split(/[,;]\s*/).filter((s) => s.trim() && !/^\(\d+\s+files?\)$/.test(s.trim())).length;
}

/**
 * SA4E-445 K1 AC#2: the index error of an INCOMPLETE SYNTHESIS report —
 * `GAP — synthesis truncated after reading N files` (N from the FILES READ
 * line; 0 when it cannot be determined). This error is the PRIMARY reason and
 * wins over JJ26 / Q3 errors when they co-occur.
 */
export function synthesisTruncatedError(text: string): string | undefined {
  const t = (text ?? '').trimStart();
  if (!t.startsWith(INCOMPLETE_SYNTHESIS_PREFIX)) return undefined;
  return `GAP — synthesis truncated after reading ${countFilesReadLine(t)} files`;
}

/**
 * SA4E-445 Q3 AC#4: the ledger error naming the unread cited files (or the 0-read
 * GAP). dot 8.7.2 Muc 2 — a CLEAN scope (`FINDINGS: 0`) that read ≥1 file is NOT a
 * GAP just because the explanation mentions another file; the 0-read GAP + the
 * declared-defect GAP stay strict (SA4E-450), only a 0-defect clean scope is spared.
 */
function ledgerError(
  unread: string[],
  declared: number | null,
  ledgerEntries: Array<{ file: string; found: boolean }> | null,
): string | undefined {
  if (declared === 0 && ledgerEntries && !ledgerEntries.some((e) => e.found)) {
    return 'GAP — no files read this session';
  }
  if (unread.length > 0) {
    if (declared === 0 && ledgerEntries && ledgerEntries.some((e) => e.found)) return undefined;
    return `GAP — cited files not in ledger: ${[...new Set(unread)].join(', ')}`;
  }
  return undefined;
}

/**
 * SA4E-445 KK4 — the canonical JJ26 fields of an index row.
 *
 * ONE implementation, ONE string source: the marker is `formatCheck(verify)`,
 * the very same function that writes the marker into the stored `.md` file.
 * Before this fix the index row hard-coded `[SYSTEM-CHECK UNVERIFIED — findings
 * not validated against workspace]`, so a clean `FINDINGS: 0` report was filed
 * as UNVERIFIED in `worker-findings-index.json` while its `.md` said
 * NO-FINDINGS — the two artifacts contradicted each other.
 *
 * SA4E-445 live `9b9af7b5` (P1): the host-verified count WINS over a soft
 * LINE failure — the row keeps `verified: true` (the rule lives in
 * `worker-findings-verify-keep.ts`; the stored `.md` marker uses it too, so
 * the two artifacts still agree).
 *
 * @param entry - The index row to update
 * @param verify - The deterministic verdict (null = no verifier ran)
 */
export function applyVerifyFields(
  entry: WorkerFindingIndexEntry,
  verify: FindingVerification | null,
): void {
  const keep = keepVerified(entry.verifiedCount ?? 0, verify, entry.error);
  entry.verified = keep ? true : (verify?.verified ?? false);
  entry.systemCheck = verify
    ? (entry.verified ? undefined : formatCheck(verify))
    : '[SYSTEM-CHECK PENDING — no verifier ran]';
}

/** The gap/error of one worker result (the SAME rule the index row uses). */
export function entryError(
  text: string,
  declared: number | null,
  ledgerEntries: Array<{ file: string; found: boolean }> | null,
  citedUnread: string[] | null = null,
): string | undefined {
  const unread = citedUnread ?? citedUnreadFor(text, ledgerEntries);
  return synthesisTruncatedError(text) ?? ledgerError(unread, declared, ledgerEntries);
}

/**
 * SA4E-451 — the DECLARED count of a VERIFIER row is the count of the
 * SURVIVING findings (the host-owned fact), not the raw `FINDINGS: <n>`
 * sentinel of the verifier body.
 *
 * A verifier that refutes EVERY claim leaves 0 surviving findings ⇒ the row
 * is NOT a mandatory verified finding: the `[VERIFIED FINDINGS]` block, the
 * host appendix AND the scorecard c3 (`droppedVerifiedViolations`, which
 * charges I2 for a `verified: true` row with `declared > 0` that the final
 * report drops) all skip it.
 *
 * LIVE EVIDENCE (the live E2E `preuat-qwen16k-r16`, the worker row #656668):
 * the verifier CONFIRMED 0 of the 2 declared findings (3 REFUTED + 2
 * denial-style CORRECTED) ⇒ the row was published as a MANDATORY finding the
 * coordinator had to report ⇒ I2 = VIOLATED (a false positive of the
 * measurement — the coordinator was RIGHT to omit it).
 *
 * `entry.verified` is NOT touched: it stays the citation-level fact ("the
 * cited file exists"), so `isCleanVerifier` and the 6-state scope contract
 * keep working — the scope reaches the REFUTED state through the SHARED
 * verdict rule (`isRefutedReport`).
 */
function survivingDeclared(
  meta: WorkerFindingMeta,
  text: string,
  declared: number | null,
): number | null {
  if (!meta.verifier) return declared;
  return isRefutedReport(text) ? 0 : declared;
}

/** Build the index-entry object (the return shape of newIndexEntry). */
function buildIndexEntryObject(
  meta: WorkerFindingMeta,
  text: string,
  declared: number | null,
  verdict: IngestVerdict,
  verify: FindingVerification | null,
  error: string | undefined,
): WorkerFindingIndexEntry {
  const declaredCount = survivingDeclared(meta, text, declared);
  const entry: WorkerFindingIndexEntry = {
    kbId: null, role: meta.role, scope: meta.scope, round: meta.round,
    verifier: meta.verifier, chars: text.length, createdAt: new Date().toISOString(),
    ...(meta.workerTabId ? { workerTabId: meta.workerTabId } : {}),
    taskKbId: meta.taskKbId ?? null,
    verifiedCount: verdict.verifiedCount,
    ...(declaredCount !== null ? { declaredCount } : {}),
    ...(error ? { error } : {}),
  };
  applyVerifyFields(entry, verify);
  return entry;
}

/** Build the new (not yet stored) index row of one worker result. */
export function newIndexEntry(
  meta: WorkerFindingMeta,
  text: string,
  declared: number | null,
  verdict: IngestVerdict,
  verify: FindingVerification | null,
  ledgerEntries: Array<{ file: string; found: boolean }> | null = null,
  citedUnread: string[] | null = null,
): WorkerFindingIndexEntry {
  // SA4E-445 K1 AC#2 + Q3 AC#4: synthesis-truncated wins; else name the unread
  // citations. `citedUnread` is computed by the caller on the PRE-sanitize text
  // (the sanitize pass rewrites `b.ts:5` into `b.ts [SYSTEM-CHECK…]:5`).
  const unread = citedUnread ?? citedUnreadFor(text, ledgerEntries);
  const error = entryError(text, declared, ledgerEntries, unread);
  return buildIndexEntryObject(meta, text, declared, verdict, verify, error);
}
