/**
 * SA4E-445 Z3 — the `[HOST-VERIFIED STRUCTURED FINDINGS]` table.
 *
 * The coordinator (16K) gets a COMPACT table of the findings that passed ALL
 * FOUR host-side checks — never the raw worker report. When the table is
 * empty the coordinator knows that NOTHING survived the source verification
 * (not that nothing was reported).
 */
import { readVerifiedFindings } from './verified-findings-store.js';
import { usableFromNCtx } from '../../pi-agent/proportional-budget.js';
import type { VerifiedFindingRecord } from './models/structured-finding.js';

/** Max findings rendered in the table (the coordinator context is 16K). */
export const MAX_VERIFIED_FINDINGS_IN_TABLE = 12;

/**
 * SA4E-454 dot 8.7.3 Muc 3 — the table ceiling SCALES with the window. The
 * hard `12` was the 16K budget; on 128K (the coordinator uses only ~28% of the
 * context) it cut 25 of 37 REAL findings and the coordinator invented `F-13..F-37`
 * (live `22907abf`). <=16K keeps `12` byte-exact (the 16K test contract); above
 * it: `min(60, max(12, floor(usable / 1500)))` — 32K→18, 64K→38, 128K→60.
 */
export function maxVerifiedFindingsForWindow(nCtx?: number): number {
  if (!nCtx || nCtx <= 16_384) return MAX_VERIFIED_FINDINGS_IN_TABLE;
  return Math.min(60, Math.max(MAX_VERIFIED_FINDINGS_IN_TABLE, Math.floor(usableFromNCtx(nCtx) / 1_500)));
}

/** One table row (~150 chars). */
function findingRow(f: VerifiedFindingRecord): string {
  return `- ${f.id} — ${f.role} — ${f.scope || '(no scope)'} — ${f.severity} — ${f.file_path}:${f.start_line}-${f.end_line} — ${f.symptom} — ${f.root_cause}`;
}

/**
 * Build the table for the coordinator prompt.
 * @returns '' when there is nothing to show (the caller keeps the prompt lean)
 */
export function buildVerifiedFindingsTable(
  sessionId: string,
  workspaceRoot: string,
  maxFindings = MAX_VERIFIED_FINDINGS_IN_TABLE,
): string {
  const findings = readVerifiedFindings(sessionId, workspaceRoot);
  if (findings.length === 0) {
    return '[HOST-VERIFIED STRUCTURED FINDINGS]\n(none — no worker finding passed the host-side source verification)';
  }
  const shown = findings.slice(0, maxFindings).map(findingRow).join('\n');
  const rest = findings.length - Math.min(findings.length, maxFindings);
  const more = rest > 0 ? `\n- … and ${rest} more (recall them with worker_findings_recall)` : '';
  return `[HOST-VERIFIED STRUCTURED FINDINGS]\n${shown}${more}`;
}
