/**
 * SA4E-445 UAT-7e010c33 (U4) — the session evidence of the UNSCANNED DIRS.
 *
 * File: {workspace}/.pi/sessions/{callerTabId}/unscanned-dirs.json
 *
 * The thinking cap can wipe the coordinator's context (the live session
 * `7e010c33` collapsed before it wrote its gaps). The UNSCANNED DIRS line is
 * then injected AGAIN by the grounded anchor — so the real gaps survive the
 * cap instead of being re-invented from memory.
 *
 * The JSON shape: `{ "dirs": [...], "generatedAt": "<ISO>" }`.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';

/** The absolute path of a session's unscanned-dirs file. */
function storePath(workspaceRoot: string, sessionId: string): string {
  return path.join(workspaceRoot, '.code-intel', 'sessions', sessionId, 'unscanned-dirs.json');
}

/**
 * Write the unscanned dirs of a session (the empty list CLEARS the file — a
 * stale list would name gaps that are no longer gaps). Fail-open: the
 * delegation summary still carries the line when the write fails.
 */
export function writeUnscannedDirs(
  workspaceRoot: string, sessionId: string, dirs: readonly string[],
): void {
  if (!workspaceRoot || !sessionId) return;
  const file = storePath(workspaceRoot, sessionId);
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    if (dirs.length === 0) { fs.rmSync(file, { force: true }); return; }
    const payload = { dirs: [...dirs], generatedAt: new Date().toISOString() };
    fs.writeFileSync(file, JSON.stringify(payload, null, 2), 'utf8');
  } catch { /* fail-open — the summary still carries the line */ }
}

/** The unscanned dirs of a session (empty when the file is absent/corrupt). */
export function readUnscannedDirs(workspaceRoot: string, sessionId: string): string[] {
  if (!workspaceRoot || !sessionId) return [];
  try {
    const raw = JSON.parse(fs.readFileSync(storePath(workspaceRoot, sessionId), 'utf8')) as { dirs?: unknown };
    if (!Array.isArray(raw?.dirs)) return [];
    return raw.dirs.filter((d): d is string => typeof d === 'string' && d.length > 0);
  } catch { return []; }
}
