/**
 * SA4E-445 PHẦN 17 — the TRANSCRIPT purge of "clear ALL chat history" (P1-2).
 *
 * THE GAP (verified on the workspace of the UAT 2026-12-01):
 *   the per-tab EVIDENCE (`.pi/sessions/<tabId>/`) was purged, but the SDK
 *   TRANSCRIPTS — `<workspaceRoot>/.pi/sessions/<timestamp>_<uuid>.jsonl`,
 *   the FULL conversation of every tab AND of every worker — stayed on disk.
 *   After the UAT session there were still 18 transcript files (40–146 KB
 *   each) with the whole conversation of the coordinator and of the 14
 *   workers. "Clear ALL chat history" must leave NO transcript behind.
 *
 * WHY THE WHOLE DIRECTORY AND NOT PER TAB: the transcript file name carries
 * the SDK session uuid, which is NOT the tab id (the tab id is the SDLC
 * Chat tab uuid) — there is no reliable 1-1 mapping. The command is
 * explicitly "clear ALL", so every transcript of the workspace goes.
 *
 * WHY IT IS SAFE: the SDK persists with `appendFileSync` (open + write +
 * close per entry), so a deleted file is simply re-created by the next
 * append. The in-RAM hosts are evicted by the caller, so the next turn
 * starts a fresh session instead of re-persisting the old entries.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { logger } from '../../logger.js';

/** The directory holding the session transcripts + the per-tab evidence. */
export function sessionsDir(workspaceRoot: string): string {
  return path.join(workspaceRoot, '.code-intel', 'sessions');
}

/** Delete ONE transcript (best effort — a locked file is reported, not thrown). */
function deleteTranscript(file: string): boolean {
  try {
    fs.rmSync(file, { force: true });
    return true;
  } catch (err) {
    logger.warn('[SessionTranscriptPurge] failed to delete a transcript', {
      file, error: err instanceof Error ? err.message : String(err),
    });
    return false;
  }
}

/**
 * Delete every SDK transcript of the workspace.
 *
 * @param workspaceRoot - The workspace root
 * @returns The number of deleted transcripts
 */
export function purgeSessionTranscripts(workspaceRoot: string): number {
  const dir = sessionsDir(workspaceRoot);
  let removed = 0;
  try {
    if (!fs.existsSync(dir)) return 0;
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (!entry.isFile() || !entry.name.endsWith('.jsonl')) continue;
      if (deleteTranscript(path.join(dir, entry.name))) removed += 1;
    }
  } catch (err) {
    logger.warn('[SessionTranscriptPurge] purge failed', {
      error: err instanceof Error ? err.message : String(err),
    });
  }
  return removed;
}
