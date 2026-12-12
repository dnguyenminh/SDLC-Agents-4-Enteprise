/**
 * SA4E-445 — the REPORT surface of the dispatch loop: the EBV ledger guidance
 * appended to the prompt, the citation sanitizer of the final report and the
 * best-effort worker diagnostic on disk.
 * (Split out of dispatch.ts — one concern per file, ≤20 lines per function.)
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { logger } from '../../logger.js';
import { loadLedger, saveLedger, renderLedger } from './evidence-ledger.js';
import { decompose } from './finding-decomposer.js';
import { setFindings, nextDirective } from './verification-cursor.js';
import { sanitizeReport } from './report-sanitize.js';
import type { PeerRegistryEntry } from './types.js';

/**
 * EBV: seed the per-session ledger from the report (once) and append the
 * evidence table + cursor directive to the prompt. Never throws.
 */
export function appendEbvGuidance(prompt: string, peer: PeerRegistryEntry, taskMessage: string): string {
  try {
    const ledger = loadLedger(peer.tabId, peer.workspaceRoot);
    if (ledger.cursor.findings.length === 0) { setFindings(ledger, decompose(taskMessage)); saveLedger(ledger); }
    return `${prompt}\n\n${renderLedger(ledger)}\n\n${nextDirective(ledger)}`;
  } catch { return prompt; }
}

/**
 * Re-verify [CONFIRMED] citations; downgrade fabricated ones (hard system-check).
 *
 * SA4E-445 Vòng 6.2 (HM3): `sessionId` is OPTIONAL (backward compatible) but
 * it ACTIVATES the session-scoped passes (`addSystemChecks()` + the unknown
 * KB-id check). The worker's own tab id is the session key of its ledger.
 */
export function applyReportSanitizer(text: string, workspaceRoot: string, sessionId?: string): string {
  const r = sanitizeReport(text, workspaceRoot, sessionId);
  if (r.downgraded > 0) logger.warn('report sanitized — fabricated CONFIRMED downgraded', { downgraded: r.downgraded });
  return r.text;
}

/**
 * SA4E-445: best-effort worker-result diagnostic to `<workspaceRoot>/.code-intel/
 * peer-worker-debug.log` so a failed delegation can be diagnosed from disk
 * (text length / tool-call count / stopReason). Never throws.
 */
export function writeWorkerDebugLog(
  workspaceRoot: string,
  role: string,
  result: { text?: string; toolCalls?: ReadonlyArray<unknown>; stopReason?: string },
): void {
  try {
    if (!workspaceRoot) return;
    const dir = path.join(workspaceRoot, '.code-intel');
    fs.mkdirSync(dir, { recursive: true });
    const preview = (result.text ?? '').replace(/\s+/g, ' ').slice(0, 200);
    fs.appendFileSync(
      path.join(dir, 'peer-worker-debug.log'),
      `${new Date().toISOString()} role=${role} textLen=${(result.text ?? '').length} ` +
      `toolCalls=${result.toolCalls?.length ?? 0} stop=${result.stopReason ?? 'n/a'} :: ${preview}\n`,
    );
  } catch { /* diagnostics must never break the turn */ }
}
