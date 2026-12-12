/**
 * SA4E-445 Vòng 6.2.2 (HM6) — the HOST sources of the compaction block.
 *
 * Every line of these helpers is GROUNDED: the host knows the task, the role,
 * the files the worker really read, the tool calls it made, the findings it
 * really submitted and the contract of the current turn. The LLM NEVER
 * replaces them — it only adds depth AFTER them (see
 * `worker-compaction-block-merge.ts`).
 *
 * (Split out of `worker-compaction-block-sections.ts` — the file grew past
 * the 200-line repo standard when the seven sections + the merge arrived.)
 */
import { readVerifiedFindings } from './verified-findings-store.js';
import { describeCoverage, verifiedReadFilesWithRanges } from './worker-read-coverage.js';
import type { VerifiedFindingRecord } from './models/structured-finding.js';

/** SA4E-445 P5: the files a worker really read (from its evidence ledger) that EXIST on disk. *
 *
 * SA4E-445 P5: now uses the single source of truth `verifiedReadFilesWithRanges`
 * so the file list is consistent with the coverage ranges and ledger `found === true`.
 */
export function filesRead(sessionId: string, workspaceRoot: string): string[] {
  const ranges = verifiedReadFilesWithRanges(sessionId, workspaceRoot);
  return ranges.map((r) => r.path);
}

/** Y2: prefer a meaningful scope/role line over greetings or wire pointers. */
function objectiveOf(task?: string): string {
  const lines = (task ?? '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const meaningful = lines.find((l) => /^(?:YOUR NARROW SCOPE:|ROLE LENS:|SCOPE:|YOUR TASK|MISSION)/i.test(l));
  const first = meaningful ?? lines.find((l) => !l.startsWith('[CLAIM-CHECK TASK POINTER]')) ?? '(the assigned review task)';
  return first.length > 180 ? `${first.slice(0, 177)}...` : first;
}

/** The `Objective` line of the host (the task the worker was given). */
export function hostObjective(task?: string): string {
  return objectiveOf(task);
}

/** The `Requirements` line of the host (the role of the worker). */
export function hostRequirements(role?: string): string {
  return role ? `${role} — stay in scope, cite file:line` : 'cite file:line';
}

/** The Work State lines (files read + tool calls + findings so far). */
export function hostWorkState(
  files: string[], toolCalls: number, findings: readonly VerifiedFindingRecord[],
): string[] {
  return [
    `Completed: ${files.length} file(s) read, ${toolCalls} tool call(s)`,
    // SA4E-445 BB2: the old wording ("Findings so far: none") read like "there
    // are no bugs" — the workers repeated it until they collapsed.
    findings.length > 0
      ? `Findings so far: ${findings.length} host-verified finding(s)`
      : 'Submitted findings so far: 0 (review the read files below and report concrete defects or FINDINGS: 0)',
  ];
}

/** Y2: the Next Move line — a synthesis turn must NOT be told to keep exploring. */
export function hostNextMove(isSynthesis?: boolean): string[] {
  return [isSynthesis
    ? 'Write the FINAL report now using ONLY the verified files above — do NOT call any more tools.'
    : 'Finish the remaining scope, then return the final report (do NOT re-read the files above).'];
}

/** SA4E-445 P5: the coverage lines of the files the worker already read (line-range aware). *
 *
 * SA4E-445 P5: now uses the single source of truth `verifiedReadFilesWithRanges`
 * so the coverage is consistent with the file list and ledger `found === true`.
 */
export function hostCoverage(sessionId: string, workspaceRoot: string): string[] {
  const ranges = verifiedReadFilesWithRanges(sessionId, workspaceRoot);
  const lines: string[] = [];
  for (const r of ranges) {
    if (lines.length >= 6) break;
    lines.push(describeCoverage(r.path, r.ranges, r.totalLines));
  }
  return lines;
}

/** The host-verified findings of THIS worker (its own findings so far). */
export function workerFindings(sessionCtx: { sessionId: string; workspaceRoot: string; parentTabId?: string }): VerifiedFindingRecord[] {
  const { sessionId, workspaceRoot, parentTabId } = sessionCtx;
  if (!parentTabId) return [];
  try {
    return readVerifiedFindings(parentTabId, workspaceRoot).filter((f) => f.workerTabId === sessionId);
  } catch {
    return [];
  }
}
