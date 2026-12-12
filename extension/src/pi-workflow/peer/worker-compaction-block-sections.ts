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
 *   - `Important Context` = the host-verified findings + the failed tool
 *                    calls of the ledger, else the digest;
 *   - `Requirements` = the role of the worker;
 *   - `Decisions`  = the worker's OWN grounded conclusions, else the digest.
 *
 * SA4E-445 Vòng 6.2.2 (HM6) — THE HOST LINE IS NEVER REPLACED:
 *   the seven sections of the digest (the LLM) are APPENDED to the grounded
 *   host lines, never substituted for them. The ONE exception is
 *   `Next Move`: the host line is the CONTRACT of the turn ⇒ it is the LAST
 *   line of that section.
 */
import {
  filesRead, hostCoverage, hostNextMove, hostObjective, hostRequirements, hostWorkState, workerFindings,
} from './worker-compaction-block-host.js';
import { mergeLines, llmWorkState } from './worker-compaction-block-merge.js';
import { groundedDecisionLines, importantContextLines } from './worker-compaction-block-decisions.js';
import { ledgerErrorLines } from './worker-compaction-context-errors.js';
import { MAX_COMPACTION_CHARS, sectionBudgets } from './worker-compaction-block-budget.js';
import { sectionsOf as summarySectionsOf, type CompactionSummary } from './models/compaction-summary.js';
import type { CompactionSections } from './models/compaction-sections.js';
import type { BlockSection } from './worker-compaction-block-content.js';
import type { VerifiedFindingRecord } from './models/structured-finding.js';

export { filesRead, workerFindings } from './worker-compaction-block-host.js';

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
  /** SA4E-445 Vòng 6.2.2 (HM6): the budget of every section (chars). */
  budgets?: Record<string, number>;
  /** The REAL context counter of the worker tab (the header). */
  contextTokens?: number;
  /** The REAL context window of the worker tab (the header + the budget). */
  contextWindow?: number;
}

/** The priority of a section that carries NOTHING (`(none yet)`). */
const EMPTY_SECTION_PRIORITY = 10;

/** The priority of a section (an empty section never outranks a real one). */
function priorityOf(base: number, lines: readonly string[]): number {
  const empty = lines.length === 1 && lines[0]?.trim() === '(none yet)';
  return empty ? EMPTY_SECTION_PRIORITY : base;
}

/** The `Decisions` section (the grounded conclusions + the LLM lines). */
function decisionsSection(
  input: BlockSectionsInput, llm: CompactionSections, budgets: Record<string, number>,
): string[] {
  const host = groundedDecisionLines(
    input.sessionId, input.workspaceRoot, input.resultText, input.thinking ?? '', budgets['Decisions'],
  );
  const fromLlm = llm.decisions.length ? llm.decisions : (input.summary?.decisions ?? []);
  const merged = mergeLines(host, fromLlm);
  return merged.length ? merged : ['(none yet)'];
}

/** The `Important Context` section (the findings + the tool errors + the LLM). */
function contextSection(
  input: BlockSectionsInput, findings: readonly VerifiedFindingRecord[],
  llm: CompactionSections, budgets: Record<string, number>,
): string[] {
  const host = findings.length ? importantContextLines(findings, undefined, budgets['Important Context']) : [];
  const errors = ledgerErrorLines(input.sessionId, input.workspaceRoot);
  const fromLlm = llm.importantContext.length ? llm.importantContext : (input.summary?.context ?? []);
  const merged = mergeLines([...host, ...errors], fromLlm);
  return merged.length ? merged : ['(none yet)'];
}

/** The `Relevant Files` section (the ledger map; the LLM only when it is empty). */
function filesSection(coverage: string[], files: string[], llmFiles: string[]): string[] {
  const host = coverage.length ? coverage : files.slice(0, 6).map((f) => `${f} — read (line ranges unknown)`);
  return mergeLines(host, host.length ? [] : llmFiles);
}

/** The sections of the block (the priority drives the drop order). */
export function sectionsOf(input: BlockSectionsInput): BlockSection[] {
  const files = filesRead(input.sessionId, input.workspaceRoot);
  const findings = workerFindings(input);
  const coverage = hostCoverage(input.sessionId, input.workspaceRoot);
  const llm = summarySectionsOf(input.summary);
  const budgets = input.budgets ?? sectionBudgets(MAX_COMPACTION_CHARS);
  const decisions = decisionsSection(input, llm, budgets);
  const context = contextSection(input, findings, llm, budgets);
  return [
    { title: 'Objective', lines: mergeLines([hostObjective(input.task)], llm.objective), priority: 60 },
    { title: 'Next Move', lines: mergeLines(llm.nextMove, hostNextMove(input.isSynthesis)), priority: 90 },
    { title: 'Work State', lines: mergeLines(hostWorkState(files, input.toolCalls, findings), llmWorkState(llm)), priority: 40 },
    { title: 'Relevant Files', lines: filesSection(coverage, files, llm.relevantFiles), priority: 75 },
    { title: 'Important Context', lines: context, priority: priorityOf(85, context) },
    { title: 'Requirements', lines: mergeLines([hostRequirements(input.role)], llm.requirements), priority: 30 },
    { title: 'Decisions', lines: decisions, priority: priorityOf(95, decisions) },
  ];
}
