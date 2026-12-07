/**
 * SA4E-445 PHẦN 9 — the SECTIONS of the compaction block.
 *
 * (Split out of worker-context-compaction-block.ts — one concern per file,
 * the repo standard keeps every file inside 200 lines.)
 *
 * Every section has an HONEST source — the block never claims something the
 * system cannot prove:
 *
 *   - `Objective`   = the first line of the task;
 *   - `Next Move`  = the contract of the current turn (a synthesis turn must
 *                    not explore any more);
 *   - `Work State` = the files the worker really read + the tool calls + the
 *                    host-verified findings so far;
 *   - `Relevant Files` = the line ranges the worker really holds (the
 *                    evidence ledger), never a fabricated path;
 *   - `Important Context` = the host-verified findings, else the digest;
 *   - `Requirements` = the role of the worker;
 *   - `Decisions`  = the worker's OWN grounded conclusions, else the digest.
 */
import { readVerifiedFindings } from './verified-findings-store.js';
import { describeCoverage, verifiedReadFilesWithRanges } from './worker-read-coverage.js';
import { decisionsLines, importantContextLines } from './worker-compaction-block-decisions.js';
import type { BlockSection } from './worker-compaction-block-content.js';
import type { CompactionSummary } from './models/compaction-summary.js';
import type { VerifiedFindingRecord } from './models/structured-finding.js';

/** The budget of the `Decisions` section (chars). */
const DECISIONS_BUDGET = 600;
/** The budget of the `Important Context` section (chars). */
const CONTEXT_BUDGET = 400;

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

/** The Work State lines (files read + tool calls + findings so far). */
function workStateLines(files: string[], toolCalls: number, findings: readonly VerifiedFindingRecord[]): string[] {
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
function nextMoveLines(isSynthesis?: boolean): string[] {
  return [isSynthesis
    ? 'Write the FINAL report now using ONLY the verified files above — do NOT call any more tools.'
    : 'Finish the remaining scope, then return the final report (do NOT re-read the files above).'];
}

/** SA4E-445 P5: the coverage lines of the files the worker already read (line-range aware). *
 *
 * SA4E-445 P5: now uses the single source of truth `verifiedReadFilesWithRanges`
 * so the coverage is consistent with the file list and ledger `found === true`.
 */
function coverageLines(sessionId: string, workspaceRoot: string): string[] {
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

/** The `Decisions` + `Important Context` sections (the content lives in `worker-compaction-block-decisions.ts`). */

/** The input of the section builder. */
export interface BlockSectionsInput {
  task?: string;
  role?: string;
  sessionId: string;
  workspaceRoot: string;
  parentTabId?: string;
  resultText: string;
  toolCalls: number;
  isSynthesis?: boolean;
  summary?: CompactionSummary;
  /**
   * SA4E-445 PHẦN 11 (EE5) — the accumulated THINKING of the worker.
   *
   * The trip-time block must find the worker's OWN conclusions where they
   * really are: the reasoning buffer. `result.text` is EMPTY at trip time
   * (the brake fires on a tool call), so the primary source of the
   * `Decisions` section was unreachable — the block could only ever show the
   * digest.
   */
  thinking?: string;
}

/** The priority of a section that carries NOTHING (`(none yet)`). */
const EMPTY_SECTION_PRIORITY = 10;

/** The priority of a section (an empty section never outranks a real one). */
function priorityOf(base: number, lines: readonly string[]): number {
  const empty = lines.length === 1 && lines[0]?.trim() === '(none yet)';
  return empty ? EMPTY_SECTION_PRIORITY : base;
}

/** The sections of the block (the priority drives the drop order). */
export function sectionsOf(input: BlockSectionsInput): BlockSection[] {
  const files = filesRead(input.sessionId, input.workspaceRoot);
  const findings = workerFindings(input);
  const coverage = coverageLines(input.sessionId, input.workspaceRoot);
  const context = importantContextLines(findings, input.summary);
  const decisions = decisionsLines(input.sessionId, input.workspaceRoot, input.resultText, input.thinking ?? '', input.summary);
  return [
    { title: 'Objective', lines: [objectiveOf(input.task)], priority: 60 },
    { title: 'Next Move', lines: nextMoveLines(input.isSynthesis), priority: 90 },
    { title: 'Work State', lines: workStateLines(files, input.toolCalls, findings), priority: 40 },
    {
      title: 'Relevant Files',
      lines: coverage.length ? coverage : files.slice(0, 6).map((f) => `${f} — read (line ranges unknown)`),
      priority: 75,
    },
    { title: 'Important Context', lines: context, priority: priorityOf(85, context) },
    { title: 'Requirements', lines: [input.role ? `${input.role} — stay in scope, cite file:line` : 'cite file:line'], priority: 30 },
    { title: 'Decisions', lines: decisions, priority: priorityOf(95, decisions) },
  ];
}
