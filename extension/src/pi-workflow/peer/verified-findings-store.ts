/**
 * SA4E-445 Z3 — the HOST-VERIFIED findings of ONE coordinator session.
 *
 * File: {workspace}/.pi/sessions/{parentTabId}/verified-findings.json
 *
 * Only findings that passed ALL FOUR deterministic checks live here. The
 * coordinator reads this file to build the `[HOST-VERIFIED STRUCTURED FINDINGS]`
 * table — so a finding that never reached the disk can never reach the report.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { logger } from '../../logger.js';
import { VerifiedFindingRecordSchema, type VerifiedFindingRecord } from './models/structured-finding.js';

/** Absolute path of a session's verified-findings file. */
function storePath(workspaceRoot: string, sessionId: string): string {
  return path.join(workspaceRoot, '.code-intel', 'sessions', sessionId, 'verified-findings.json');
}

/** The dedup key of one finding (same file + range + role = same finding). */
export function verifiedFindingKey(r: VerifiedFindingRecord): string {
  return `${r.file_path}:${r.start_line}-${r.end_line}:${r.role}`;
}

/**
 * SA4E-454 dot 8.7.2 Muc 1 — two records are the SAME finding when they name
 * the same file + role and their line ranges overlap or sit within 2 lines
 * (a Doer R1 `79-81` and a Verifier R2 `80-80` are the SAME defect, not two).
 */
export function sameFindingLocation(a: VerifiedFindingRecord, b: VerifiedFindingRecord): boolean {
  const norm = (p: string) => p.replace(/\\/g, '/').toLowerCase();
  if (norm(a.file_path) !== norm(b.file_path) || a.role !== b.role) return false;
  return a.start_line <= b.end_line + 2 && b.start_line <= a.end_line + 2;
}

/**
 * SA4E-454 dot 8.7.2 Muc 1 — a record belongs to a worker when the worker is
 * its ORIGINAL submitter OR one of its confirmers (the EE2 isolation between
 * OTHER workers is unchanged — only the confirmer chain is added).
 */
export function matchesWorkerTab(r: VerifiedFindingRecord, workerTabId: string): boolean {
  return r.workerTabId === workerTabId || (r.confirmedByTabIds?.includes(workerTabId) ?? false);
}

/** Read the verified findings of a session (a corrupt file is treated as empty). */
export function readVerifiedFindings(sessionId: string, workspaceRoot: string): VerifiedFindingRecord[] {
  if (!sessionId || !workspaceRoot) return [];
  const file = storePath(workspaceRoot, sessionId);
  if (!fs.existsSync(file)) return [];
  try {
    const raw = JSON.parse(fs.readFileSync(file, 'utf8')) as { findings?: unknown[] };
    return (raw.findings ?? [])
      .map((f) => VerifiedFindingRecordSchema.safeParse(f))
      .filter((p) => p.success)
      .map((p) => p.data);
  } catch (err) {
    logger.warn('[VerifiedFindings] unreadable store ignored', { file, error: String(err) });
    return [];
  }
}

/** Persist the findings of a session; true when the write succeeded. */
function writeFindings(sessionId: string, workspaceRoot: string, findings: VerifiedFindingRecord[]): boolean {
  const file = storePath(workspaceRoot, sessionId);
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify({ findings }, null, 2), 'utf8');
    return true;
  } catch (err) {
    logger.warn('[VerifiedFindings] write failed', { file, error: String(err) });
    return false;
  }
}

/**
 * SA4E-454 dot 8.7.2 Muc 1 — a DIFFERENT worker confirmed an existing finding
 * (a Round-2 Verifier of a Round-1 Doer). Merge IN PLACE: keep the canonical
 * `id` (no phantom `F-02`), record the confirmer in `confirmedByTabIds`, and
 * bump `round`/`verifiedAt` when the confirmation is newer.
 */
function mergeConfirmation(
  existing: VerifiedFindingRecord[], idx: number, record: VerifiedFindingRecord,
  sessionId: string, workspaceRoot: string,
): VerifiedFindingRecord | undefined {
  const match = existing[idx]!;
  const sameWorker = match.workerTabId === record.workerTabId || (match.confirmedByTabIds ?? []).includes(record.workerTabId);
  if (sameWorker) return undefined; // internal dedup of ONE worker — no new record
  const merged: VerifiedFindingRecord = {
    ...match,
    confirmedByTabIds: [...new Set([...(match.confirmedByTabIds ?? []), record.workerTabId])],
    ...(record.round > match.round ? { round: record.round, verifiedAt: record.verifiedAt } : {}),
  };
  existing[idx] = merged;
  return writeFindings(sessionId, workspaceRoot, existing) ? merged : undefined;
}

/**
 * Append one verified finding (deduped by file + range + role, or by a nearby
 * same-file/same-role location). A different worker confirming an existing
 * finding merges in place instead of appending a duplicate id.
 * @returns The stored record, or undefined when the write failed / it is a dup.
 */
export function appendVerifiedFinding(
  sessionId: string,
  workspaceRoot: string,
  record: VerifiedFindingRecord,
): VerifiedFindingRecord | undefined {
  if (!sessionId || !workspaceRoot) return undefined;
  const existing = readVerifiedFindings(sessionId, workspaceRoot);
  const key = verifiedFindingKey(record);
  const idx = existing.findIndex((r) => verifiedFindingKey(r) === key || sameFindingLocation(r, record));
  if (idx === -1) return writeFindings(sessionId, workspaceRoot, [...existing, record]) ? record : undefined;
  return mergeConfirmation(existing, idx, record, sessionId, workspaceRoot);
}

/** The next finding id of a session (`F-01`, `F-02`, …). */
export function nextFindingId(sessionId: string, workspaceRoot: string): string {
  return `F-${String(readVerifiedFindings(sessionId, workspaceRoot).length + 1).padStart(2, '0')}`;
}

/**
 * SA4E-445 Z5: how many findings of ONE worker passed the host verification.
 * It is the Z3 ↔ Z5 bridge (the reply envelope carries this counter).
 */
export function verifiedFindingsCount(sessionId: string, workspaceRoot: string, workerTabId: string): number {
  if (!sessionId || !workspaceRoot || !workerTabId) return 0;
  try {
    // dot 8.7.2 Muc 1: the Doer AND its confirmer (confirmedByTabIds) both count.
    return readVerifiedFindings(sessionId, workspaceRoot).filter((f) => matchesWorkerTab(f, workerTabId)).length;
  } catch { return 0; }
}
