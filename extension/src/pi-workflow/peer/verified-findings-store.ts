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
  return path.join(workspaceRoot, '.pi', 'sessions', sessionId, 'verified-findings.json');
}

/** The dedup key of one finding (same file + range + role = same finding). */
export function verifiedFindingKey(r: VerifiedFindingRecord): string {
  return `${r.file_path}:${r.start_line}-${r.end_line}:${r.role}`;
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

/**
 * Append one verified finding (deduped by file + range + role).
 * @returns The stored record, or undefined when the write failed.
 */
export function appendVerifiedFinding(
  sessionId: string,
  workspaceRoot: string,
  record: VerifiedFindingRecord,
): VerifiedFindingRecord | undefined {
  if (!sessionId || !workspaceRoot) return undefined;
  const existing = readVerifiedFindings(sessionId, workspaceRoot);
  const key = verifiedFindingKey(record);
  if (existing.some((r) => verifiedFindingKey(r) === key)) return undefined;
  const file = storePath(workspaceRoot, sessionId);
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify({ findings: [...existing, record] }, null, 2), 'utf8');
    return record;
  } catch (err) {
    logger.warn('[VerifiedFindings] write failed', { file, error: String(err) });
    return undefined;
  }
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
    return readVerifiedFindings(sessionId, workspaceRoot).filter((f) => f.workerTabId === workerTabId).length;
  } catch { return 0; }
}
