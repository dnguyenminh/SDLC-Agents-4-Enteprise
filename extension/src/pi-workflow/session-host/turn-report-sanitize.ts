/**
 * SA4E-445 U6 — the FINAL report of a USER turn goes through the SAME
 * system-check as a worker reply.
 *
 * UAT 2026-11-28 (msg[233]): the coordinator published
 * `backend/src/modules/code-intel/rag.ts:389 → CÓ THẬT` and
 * `extension/src/webview/OpenEditor.tsx:87 → CÓ THẬT` — neither file exists.
 * `applyReportSanitizer` only ran on a peer turn, so the report the USER read
 * was never verified. This module is the one call site every user turn uses.
 */
import { sanitizeReport } from '../peer/report-sanitize.js';

/**
 * SA4E-445 AA7 — collapse the EXCESS blank lines of the visible bubble.
 *
 * LIVE EVIDENCE: the UI bubble ended with ~200 trailing `\n` chars and had
 * `\n{4,}` runs in the middle (the markdown renderer showed a huge gap).
 */
export function collapseBlankLines(text: string): string {
  if (!text) return text;
  return text.replace(/\n{3,}$/g, '\n').replace(/\n{4,}/g, '\n\n');
}

/**
 * Sanitize the visible text of a turn against the REAL workspace (no-op when empty).
 *
 * SA4E-445 Vòng 6.2 (HM3): `sessionId` is OPTIONAL (backward compatible) but
 * it is what ACTIVATES the session-scoped passes: `addSystemChecks()` (the
 * "[SYSTEM-CHECK: not read this session]" labels) and the unknown-KB-id check.
 * Before this change NO call site passed it ⇒ both passes were dead code.
 */
export function sanitizeVisibleReport(text: string, workspaceRoot?: string, sessionId?: string): string {
  if (!text) return text;
  const sanitized = workspaceRoot ? sanitizeReport(text, workspaceRoot, sessionId).text : text;
  return collapseBlankLines(sanitized);
}
