/**
 * SA4E-445 — the PROTOCOL LINES of the host-verified findings of one worker.
 *
 * WHY (LIVE EVIDENCE — the live r20 run): the qa worker of
 * `e2e/src/screenplay/interactions` REALLY found the golden defect — the host
 * ACCEPTED it through `submit_finding` (`start_line: 21`, the quote matched the
 * file on disk) — but its PROSE report used its own labels
 * (`**F-01** — path:21 — symptom — root cause`) instead of the protocol line
 * (`FINDING: <file>:<line>`) ⇒ the conclusion parser found NO conclusion, the
 * coordinator had no protocol line to cite and the scorecard saw
 * `claimedScopes: 0` (the claim was invisible although the finding was REAL).
 *
 * THE RULE: the stored report keeps the worker's prose AND gains the protocol
 * lines of the findings THIS worker submitted and the host verified against the
 * real source. The block is:
 *   - built ONLY from the host-verified store (never from prose, never
 *     invented) — the same source the coordinator's
 *     `[HOST-VERIFIED STRUCTURED FINDINGS]` table is built from;
 *   - added ONLY for the findings the report does not already carry as a
 *     protocol line (the ONE conclusion parser decides that) ⇒ a compliant
 *     report is never duplicated;
 *   - NEVER added to a REFUTED report (a report that refutes every claim).
 */
import { parseConclusions } from './models/worker-conclusion.js';
import { isRefutedReport } from './finding-verify-verdict.js';
import { readVerifiedFindings } from './verified-findings-store.js';
import type { VerifiedFindingRecord } from './models/structured-finding.js';

/** The header of the block (the provenance is visible to every reader). */
export const PROTOCOL_LINES_HEADER =
  '[HOST-VERIFIED FINDINGS — the protocol lines of the findings that passed the source check]';

/** Strip the markdown decoration (a backtick would become a new anchor). */
function plain(text: string): string {
  return (text ?? '').replace(/[`*_]/g, '').replace(/\s+/g, ' ').trim();
}

/** One protocol line: `FINDING: <file>:<start>-<end> — <symptom> [F-01]`. */
function protocolLine(f: VerifiedFindingRecord): string {
  return `FINDING: ${f.file_path}:${f.start_line}-${f.end_line} — ${plain(f.symptom)} [${f.id}]`;
}

/** The key of a citation (basename + line — the path may be bare). */
function citationKey(filePath: string, line: number): string {
  return `${filePath.split('/').pop()}:${line}`;
}

/** The protocol lines the report ALREADY carries (the ONE conclusion parser). */
function claimedKeys(text: string): Set<string> {
  const out = new Set<string>();
  for (const c of parseConclusions(text)) {
    if (c.kind === 'FINDING') out.add(citationKey(c.file_path, c.line));
  }
  return out;
}

/** The protocol lines of the findings the report does not carry yet. */
export function protocolLinesFor(text: string, findings: readonly VerifiedFindingRecord[]): string {
  if (findings.length === 0) return '';
  if (isRefutedReport(text)) return '';
  const claimed = claimedKeys(text);
  const missing = findings.filter((f) => !claimed.has(citationKey(f.file_path, f.start_line)));
  if (missing.length === 0) return '';
  return [PROTOCOL_LINES_HEADER, ...missing.map(protocolLine)].join('\n');
}

/**
 * Append the protocol lines of the host-verified findings of ONE worker.
 *
 * @param text - The stored worker report
 * @param workerTabId - The worker that produced the report (undefined = none)
 * @param sessionId - The coordinator session (the store lives under it)
 * @param workspaceRoot - The workspace root
 */
export function appendProtocolLines(
  text: string, workerTabId: string | undefined, sessionId: string, workspaceRoot: string,
): string {
  if (!workerTabId) return text;
  const findings = readVerifiedFindings(sessionId, workspaceRoot)
    .filter((f) => f.workerTabId === workerTabId);
  const block = protocolLinesFor(text, findings);
  return block ? `${text}\n${block}` : text;
}
