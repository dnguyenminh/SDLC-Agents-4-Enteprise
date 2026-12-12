/**
 * SA4E-445 D5 — the CONTENT guard of a report write (the sanitizer pass).
 *
 * Extracted from `report-write-guard.ts` (one concern per file — the wrappers
 * of the tools live there, the CONTENT verification lives here) so that the
 * `edit` guard can reuse it without a circular import.
 *
 * WHAT IT DOES: a report-like markdown file is re-verified against the REAL
 * workspace before it is written; every CONFIRMED marker whose citation does
 * not verify is downgraded to UNVERIFIED and the model is told about it.
 *
 * Scope: report-like markdown files only (the file NAME carries a report
 * token). Planning/user documents (BRD/FSD/TDD/STP/STC/UG/DPG/RLN) are NOT
 * guarded — they legitimately cite files that do not exist YET.
 */
import { sanitizeReport } from '../peer/report-sanitize.js';

/** File-name tokens that mark a markdown file as a VERDICT REPORT. */
const REPORT_TOKENS = ['report', 'finding', 'assessment', 'review', 'security', 'analysis', 'audit', 'verification'];

/** True when the written file is a report-like markdown document. */
export function isReportLikePath(filePath: string): boolean {
  const p = String(filePath ?? '').replace(/\\/g, '/').toLowerCase();
  if (!p.endsWith('.md')) return false;
  const base = p.slice(p.lastIndexOf('/') + 1);
  return REPORT_TOKENS.some((t) => base.includes(t));
}

/** The outcome of the report guard for one write. */
export interface ReportWriteGuard {
  /** The content that must be written (sanitized). */
  content: string;
  /** How many CONFIRMED markers were downgraded. */
  downgraded: number;
  /** The system note (empty when nothing was downgraded). */
  note: string;
}

/**
 * Re-verify a report before it is written.
 *
 * @param filePath the target path of the write
 * @param content the content the model wants to write
 * @param workspaceRoot the workspace the citations are verified against
 * @param sessionId the session key (activates the session-scoped passes)
 */
export function guardReportContent(filePath: string, content: string, workspaceRoot: string, sessionId?: string): ReportWriteGuard {
  if (!isReportLikePath(filePath) || !content) return { content, downgraded: 0, note: '' };
  const result = sanitizeReport(content, workspaceRoot, sessionId);
  if (result.downgraded === 0) return { content: result.text, downgraded: 0, note: '' };
  // The note must NOT contain the verdict token itself — otherwise a second
  // pass over the same file would "downgrade" the note.
  const note =
    `SYSTEM-CHECK: ${result.downgraded} confirmed marker(s) were downgraded to UNVERIFIED — ` +
    'the cited file/line/symbol does not exist in the workspace. Re-read the real file and fix the ' +
    'citation (or report the finding as UNVERIFIED).';
  return { content: `${result.text}\n\n> ${note}\n`, downgraded: result.downgraded, note };
}
