/**
 * SA4E-445 v2.6 — worker findings → KB (single source of truth).
 *
 * Problem (UAT 14:23, tab 55d17e42): the blocking team-review injected every
 * worker's raw findings into the parent prompt; the 16K parent hit the 70%
 * headroom brake before its first tool call and wrote a report from noise.
 *
 * Fix (per user): each worker result is ingested into the KB under its OWN
 * knowledge type (WORKER_FINDING — hidden from normal KB searches) and a
 * session-scoped source (worker-findings/… or worker-verdicts/…). The parent
 * only receives an INDEX (ids + metadata); it pulls the parts it needs via
 * the worker_findings_recall tool, where an LLM selects the relevant content.
 *
 * (Split: index-row semantics → worker-findings-kb-index-entry.ts;
 *  KB transport + row error → worker-findings-kb-store-entry.ts.)
 */
import { debugError } from '../../debug-logger.js';
import { appendWorkerFindingsIndex } from '../session-host/worker-findings-index.js';
import type { WorkerFindingIndexEntry, WorkerFindingMeta } from '../session-host/worker-findings-types.js';
import { stripLeadingIntentChatter } from './worker-intent-filter.js';
import { hasNegativeConclusion, hasStructuredFinding } from './worker-report-shape.js';
import { declaredFindingsCount } from './worker-report-protocol.js';
import { verifyFinding } from './finding-verify.js';
import { capFindingText } from './worker-findings-capping.js';
import { writeLocalCopy } from './worker-findings-local-copy.js';
import { ingestVerdict, type IngestVerdict } from './worker-findings-ingest-verdict.js';
import { INCOMPLETE_SYNTHESIS_PREFIX, newIndexEntry, citedUnreadFor, applyVerifyFields, entryError } from './worker-findings-kb-index-entry.js';
import { keepVerified } from './worker-findings-verify-keep.js';
import { storedText, type LedgerEntries } from './worker-findings-kb-text.js';
import { appendProtocolLines } from './worker-report-protocol-lines.js';
import { scopeFilesOf } from './worker-scope-files.js';
import { storeEntry, workerFindingSource } from './worker-findings-kb-store-entry.js';
import { UNSTRUCTURED_THINKING_HEADER } from './worker-thinking-fallback.js';

/** SA4E-445 fix #4b — the reply carried no reportable finding. */
export const GAP_NO_STRUCTURED_FINDING = 'GAP — worker reply contains no structured finding';

// Re-export workerFindingSource from store-entry (kept here to avoid circular import)
export { workerFindingSource } from './worker-findings-kb-store-entry.js';

/** Strip markdown code fences from raw-thinking before storing. */
function stripCodeFences(text: string): string {
  return text.replace(/```[\s\S]*?```/g, '[code block omitted — unverified thinking]');
}

/**
 * SA4E-445 K2 — code fences are stripped ONLY from raw-thinking / incomplete
 * synthesis (fabricated code must never be stored/recalled). A STRUCTURED
 * report (`FINDINGS: n`) keeps its code blocks verbatim (AC#3, no regression).
 */
function isRawThinkingStart(text: string): boolean {
  const s = text.trimStart();
  return s.startsWith(UNSTRUCTURED_THINKING_HEADER) || s.startsWith(INCOMPLETE_SYNTHESIS_PREFIX);
}

/** SA4E-445 JJ26 — run verifyFinding deterministically (<5ms) on the full stored text.
 *
 * SA4E-445 (live r21): the files ASSIGNED to the worker are the grounding
 * context of a report that cites NO file (a verifier that refutes a finding
 * usually names the symbol + the line, not the path) ⇒ the host used to stamp
 * `[SYSTEM-CHECK UNVERIFIED — not found: …]` on a CORRECT refutation.
 */
function verifyWorkerFindings(
  fullText: string, workspaceRoot: string, scopeFiles: readonly string[] = [],
): ReturnType<typeof verifyFinding> | null {
  try {
    return verifyFinding(fullText, workspaceRoot, scopeFiles);
  } catch (err) {
    debugError('[WorkerFindingsKb] verifyFinding failed', err instanceof Error ? err : new Error(String(err)));
    return null;
  }
}

/** Strip intent chatter, code fences (raw-thinking only), and cap — or null if empty. */
function prepareIngestText(findings: string): { fullText: string; cleanText: string; text: string } | null {
  const fullText = stripLeadingIntentChatter(findings ?? '');
  if (!fullText) return null;
  const cleanText = isRawThinkingStart(fullText) ? stripCodeFences(fullText) : fullText;
  const text = capFindingText(cleanText);
  return { fullText, cleanText, text };
}

/** Resolve the ingest verdict, declared count, and verify result for one worker result. */
function resolveVerdict(
  cleanText: string,
  meta: WorkerFindingMeta,
  workspaceRoot: string,
): { verdict: IngestVerdict; declared: number | null; verify: ReturnType<typeof verifyFinding> | null } {
  const verdict = ingestVerdict(cleanText, meta, workspaceRoot);
  const declared = verdict.banner ? null : declaredFindingsCount(cleanText);
  const verify = verifyWorkerFindings(cleanText, workspaceRoot, scopeFilesOf(meta.scope));
  return { verdict, declared, verify };
}

/**
 * Store the entry in the KB, re-apply the canonical JJ26 fields, then append
 * the index row.
 *
 * SA4E-445 KK4: the ORDER is the contract — `storeEntry` writes the row, then
 * the canonical `verified` + `systemCheck` fields are re-applied (the stored
 * report and the index row can never disagree), and only THEN is the row
 * appended to `worker-findings-index.json` (the file the coordinator reads).
 */
async function storeAndIndex(
  entry: WorkerFindingIndexEntry,
  meta: WorkerFindingMeta,
  workspaceRoot: string,
  text: string,
  fullText: string,
  verdict: IngestVerdict,
  verify: ReturnType<typeof verifyFinding> | null,
  declared: number | null,
): Promise<void> {
  await storeEntry(entry, meta, text, fullText, verdict, verify, { declared });
  applyVerifyFields(entry, verify);
  appendWorkerFindingsIndex(meta.sessionId, workspaceRoot, entry);
}

/**
 * The STORED text of one worker result.
 *
 * SA4E-445 (live r20) — the PROTOCOL LINES of the host-verified findings are
 * appended to the stored report: the prose keeps the worker's reasoning and
 * the report ALSO carries the machine-readable `FINDING: <file>:<line>` lines
 * of the findings THIS worker submitted and the host verified (a compliant
 * report is never duplicated). A raw-thinking / incomplete-synthesis report
 * NEVER gets them — it concluded nothing.
 */
function storedReportText(
  cleanText: string, meta: WorkerFindingMeta, workspaceRoot: string,
  ledgerEntries: LedgerEntries, verify: ReturnType<typeof verifyFinding> | null, keep: boolean,
): string {
  const stored = storedText(cleanText, ledgerEntries, workspaceRoot, verify, keep);
  return isRawThinkingStart(cleanText)
    ? stored
    : appendProtocolLines(stored, meta.workerTabId, meta.sessionId, workspaceRoot);
}

/**
 * Persist ONE worker result in the KB and record it in the parent's index.
 * A KB failure is NOT hidden: the index row carries kbId=null + the error so
 * the parent reports the gap instead of assuming the findings exist.
 *
 * @param meta - Producer metadata (session, role, scope, round, verifier)
 * @param workspaceRoot - Workspace of the parent session
 * @param findings - Worker reply text
 * @returns The index entry, or null when there was nothing to store
 */
export async function ingestWorkerFindings(
  meta: WorkerFindingMeta,
  workspaceRoot: string,
  findings: string,
  ledgerEntries: Array<{ file: string; found: boolean }> | null = null,
): Promise<WorkerFindingIndexEntry | null> {
  const prepared = prepareIngestText(findings);
  if (!prepared || !meta.sessionId) return null;
  const { fullText, cleanText } = prepared;
  // SA4E-445 KK3: the deterministic verify runs on the CLEAN text (before the
  // Q3 ledger pass writes the inline labels) — an annotation never changes a verdict.
  const { verdict, declared, verify } = resolveVerdict(cleanText, meta, workspaceRoot);
  const citedUnread = citedUnreadFor(cleanText, ledgerEntries);
  // SA4E-445 live `9b9af7b5` (P1): the KEEP decision is computed BEFORE the
  // text is built — the stored `.md` marker and the index row use the SAME
  // decision (the two artifacts can never disagree — KK4).
  const keep = keepVerified(verdict.verifiedCount, verify, entryError(cleanText, declared, ledgerEntries, citedUnread));
  const text = storedReportText(cleanText, meta, workspaceRoot, ledgerEntries, verify, keep);
  const entry = newIndexEntry(meta, text, declared, verdict, verify, ledgerEntries, citedUnread);
  entry.localPath = writeLocalCopy(meta, text, workspaceRoot);
  await storeAndIndex(entry, meta, workspaceRoot, text, fullText, verdict, verify, declared);
  return entry;
}
