/**
 * SA4E-445 BB1 — the GROUNDED findings anchor of a coordinator session.
 *
 * LIVE EVIDENCE (session `75098fd8`, 2026-11-30): after the thinking cap the
 * coordinator's context collapsed to 396 tokens, it forgot the 16 KB ids of
 * its own session and invented `#651277, #651291, #651300, …` — then burned
 * 12 `worker_findings_recall` calls chasing ids that never existed.
 *
 * The anchor is the GROUND TRUTH of the session: the real session date, the
 * VALID KB ids (with their scope + VERIFIED/GAP status) and the ACCEPTED
 * findings of `verified-findings.json`. It is injected into every thinking
 * budget continuation prompt, so the coordinator can never invent an id.
 */
import { readWorkerFindingsIndex } from './worker-findings-index.js';
import { trimGroundedAnchor } from './session-findings-anchor-trim.js';
import { readVerifiedFindings } from '../peer/verified-findings-store.js';
import { readUnscannedDirs } from '../peer/delegation-unscanned-dirs-store.js';
import { scopeStatus } from '../peer/worker-findings-status.js';
import { isVietnameseCoordinator } from '../peer/coordinator-language.js';
import type { WorkerFindingIndexEntry } from './worker-findings-types.js';
import type { VerifiedFindingRecord } from '../peer/models/structured-finding.js';

/** The hard cap of the anchor (chars) — it competes with the context it saves. */
// SA4E-445 JJ30 fix: raised from 1200 → 2400 to accommodate role prefix fix and full findings block
export const MAX_GROUNDED_FINDINGS_CHARS = 2400;

/** The REAL session date (never invented — the coordinator made one up). */
export function realSessionDate(): string {
  return new Date().toISOString().slice(0, 10);
}

/** One row per VALID KB id of the session (`#id (role → scope) <STATUS>`). */
function validIdRows(index: readonly WorkerFindingIndexEntry[]): string[] {
  const seen = new Set<number>();
  const rows: string[] = [];
  for (const e of index) {
    if (e.kbId === null || seen.has(e.kbId)) continue;
    seen.add(e.kbId);
    // SA4E-445 PHẦN 18 (`R1`): the status is NEVER re-derived here — the
    // 6-state rule lives in `worker-findings-status.ts` (ONE source). The old
    // `e.error ? 'GAP' : (e.verifiedCount ? 'VERIFIED' : 'OK')` printed GAP
    // for a scope whose quote matched the disk and VERIFIED for a claim
    // nobody ever checked.
    // SA4E-445 JJ30 fix: only prepend `${e.role} → ` when scope doesn't already start with it (avoid duplicate prefix)
    const status = scopeStatus(e, index);
    const rolePrefix = e.scope.startsWith(`${e.role} → `) ? '' : `${e.role} → `;
    rows.push(`#${e.kbId} (${rolePrefix}${e.scope}) ${status}`);
  }
  return rows;
}

/** One row per ACCEPTED (host-verified) finding of the session. */
function acceptedRows(records: readonly VerifiedFindingRecord[]): string[] {
  return records.map((r) => `${r.id} ${r.file_path}:${r.start_line}-${r.end_line} [${r.severity}] ${r.symptom}`.slice(0, 180));
}

/** The grounded anchor of a session (the valid ids + the accepted findings + verified files + reply language). */
export function compactSessionFindingsAnchor(
  sessionId: string, 
  workspaceRoot: string,
  verifiedFiles: readonly string[] = [],
  replyLanguage?: string,
): string {
  if (!sessionId || !workspaceRoot) return '';
  const index = readWorkerFindingsIndex(sessionId, workspaceRoot);
  const ids = validIdRows(index);
  const accepted = acceptedRows(readVerifiedFindings(sessionId, workspaceRoot));
  // SA4E-445 UAT-7e010c33 (U4): the REAL gaps of the delegation (the file is
  // absent ⇒ the anchor stays BYTE-EXACT as before).
  const unscanned = readUnscannedDirs(workspaceRoot, sessionId);
  if (ids.length === 0 && accepted.length === 0 && unscanned.length === 0) return '';
  const dateLine = `Session date: ${realSessionDate()}`;
  // SA4E-445 Part 2+3: include verified files and reply language in anchor
  const resolvedReplyLanguage = isVietnameseCoordinator(sessionId) ? 'Vietnamese' : replyLanguage;
  return trimGroundedAnchor(dateLine, ids, accepted, MAX_GROUNDED_FINDINGS_CHARS, unscanned, verifiedFiles, replyLanguage);
}
