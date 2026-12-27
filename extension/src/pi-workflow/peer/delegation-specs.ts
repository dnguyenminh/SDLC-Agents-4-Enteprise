/**
 * SA4E-445 — the WORKER SPEC builders (one brief per agent run).
 *
 * SA4E-445 fix #7: the retry brief used to be a near-copy of the original
 * (UAT 2026-11-27: 3104 → 3202 chars), so the worker re-read the same files
 * and died the same way. The new brief lists the files already covered, caps
 * the findings, states the scope again and bounds the work.
 */
import { WORKER_REPORT_FORMAT, WORKER_TOOL_GUIDANCE } from './worker-tool-guidance.js';
import { WORKER_CONCLUSION_NOTE } from './models/worker-conclusion.js';
import { buildRoleGuidanceBlock } from './role-guidance.js';
import { formatScopeLabel } from './delegation-scopes-plan.js';
import { assignRolesToScopes } from './role-affinity.js';
import { classifyFailure, guidanceForFailure, isCircuitBreaker } from './failure-category.js';
import type { RoleScopeAssignment } from './models/role-keywords.js';
import { workerBudgetLines } from './delegation-budget.js';
import { MAX_COVERED_FILES_IN_BRIEF, WORKER_MAX_FINDINGS } from './worker-budget.js';
import type { RetryContext, WorkerSpec } from './delegation-types.js';

/**
 * Task text for one worker: role lens + tools + scope + budget + report format.
 *
 * SA4E-445 FIX: the tool order follows in the TOOLS line — the ROLE LENS must
 * not repeat it ("Read first: … mem_search, code_search, read_code_block" said
 * the same thing twice per worker prompt).
 *
 * SA4E-445 Vòng 2.5 (Lane 4): the QA runtime-check contract is part of the
 * qa-agent ROLE LENS (role-guidance-data.ts) — NOT a separate block. A
 * separate 449-char block broke the PINNED 16K leaf budget (blueprint PHẦN 6 /
 * Z1 — `systemPrompt + tools + user#1` ≤ 8.400 chars) and the 16K model reads
 * the lens ONCE anyway.
 *
 * SA4E-445 vá 4 (P1) — the scope is rendered with `formatScopeLabel`: the
 * CLEAN label (the base dir + the file basenames), never the raw
 * `#files=…` batch syntax. `spec.scope` itself keeps the raw string (the
 * ownership/registry key must not change).
 */
function buildWorkerTask(task: string, role: string, scope?: string, nCtx?: number): string {
  return (
    `${task}\n\nYou are the ${role}.` +
    (scope
      ? `\n\nYOUR NARROW SCOPE: ${formatScopeLabel(scope)} — review ONLY this area. Do NOT explore outside it.`
      : '') +
    `\n\n${buildRoleGuidanceBlock(role, { toolPolicyFollows: true })}\n` +
    `TOOLS: ${WORKER_TOOL_GUIDANCE}\n` +
    `Do NOT read AGENTS.md / GEMINI.md - already in your system prompt.\n\n` +
    `${workerBudgetLines(nCtx)}\n\n` +
    // SA4E-445 PHẦN 11 (EE5): the conclusion note is part of the TASK — the
    // worker must be told to record its conclusions DURING the exploration,
    // otherwise the trip-time block has no grounded source for `Decisions`.
    `${WORKER_CONCLUSION_NOTE}\n` +
    // SA4E-454 Part B: scope-mismatch feedback (28 chars, budget-safe).
    `OOS? Say OOS s=<r> r=<line>\n` +
    `Stay ONLY within your scope. ${WORKER_REPORT_FORMAT}`
  );
}

/**
 * Round 1 specs: one review worker per scope. Roles are paired with scopes by
 * affinity (B2) — an architect is never sent to an e2e folder. Without scopes,
 * one worker per role reviews the raw task.
 * @param assignments - Pre-computed pairing; computed from roles/scopes when absent
 * @param nCtx - The worker context window (the prompt states the REAL file ceiling)
 */
export function buildInitialSpecs(
  task: string,
  roles: readonly string[],
  scopes?: readonly string[],
  assignments?: readonly RoleScopeAssignment[],
  nCtx?: number,
  accessMode?: 'read-only' | 'write',
): WorkerSpec[] {
  const pairs: readonly { role: string; scope?: string }[] =
    assignments && assignments.length > 0
      ? assignments
      : scopes && scopes.length > 0
        ? assignRolesToScopes(roles, scopes)
        : roles.map((role) => ({ role }));
  return pairs.map(({ role, scope }) => ({
    role,
    title: scope ? `${role} → ${scope}` : role,
    task: buildWorkerTask(task, role, scope, nCtx),
    ...(scope ? { scope } : {}),
    attempt: 1,
    accessMode,
  }));
}

/** Format a line range as "start-end" (or just "start" if single line). */
function formatRange(range: { start: number; end: number }): string {
  return range.start === range.end ? String(range.start) : `${range.start}-${range.end}`;
}

/** Format verified read ranges for the "ALREADY CHECKED" block. */
function formatVerifiedRanges(
  ranges: readonly { path: string; ranges: readonly { start: number; end: number }[] }[],
): string {
  return ranges
    .slice(0, MAX_COVERED_FILES_IN_BRIEF)
    .map((r) => `${r.path}:${r.ranges.map(formatRange).join(',')}`)
    .join(', ');
}

/** The "already checked" block of a retry brief (empty when nothing is known). */
export function coveredFilesBlock(
  filesCovered: readonly string[],
  verifiedReadRanges?: readonly { path: string; ranges: readonly { start: number; end: number }[] }[],
): string {
  if (verifiedReadRanges && verifiedReadRanges.length > 0) {
    // Q4 fix: include line ranges from P5, neutral wording to avoid contradicting
    // "MUST cite a file you ACTUALLY read this session"
    const formatted = formatVerifiedRanges(verifiedReadRanges);
    return `\nPREVIOUSLY READ — re-read only lines/files needed to verify a defect: ${formatted}\n`;
  }
  const covered = filesCovered.slice(0, MAX_COVERED_FILES_IN_BRIEF);
  if (!covered.length) return '';
  // Q4 fix: neutral wording — "PREVIOUSLY READ" instead of "do NOT re-read these"
  // to avoid contradicting "MUST cite a file you ACTUALLY read this session"
  return `\nPREVIOUSLY READ — re-read only lines/files needed to verify a defect: ${covered.join(', ')}\n`;
}

/** The scope label of a retry brief (the clean form — never the raw `#files=`). */
function retryScopeLabel(scope?: string): string {
  return scope ? formatScopeLabel(scope) : '"your original scope"';
}

/** The task text of a retry/recreate brief. */
function buildRetryTask(spec: WorkerSpec, failure: string, ctx: RetryContext): string {
  // SA4E-445 Bug #2: a circuit-breaker trip must CHANGE the strategy — the UAT
  // retry resubmitted a near-identical task and reproduced the same doom loop.
  const category = classifyFailure(failure);
  const guidance = guidanceForFailure(failure);
  const strategy = isCircuitBreaker(category)
    ? `CHANGED STRATEGY REQUIRED (${category}): do NOT repeat the previous tool sequence — ${guidance}\n`
    : '';
  return (
    `${spec.task}\n\nPREVIOUS ATTEMPT FAILED: ${failure}\n` +
    strategy +
    coveredFilesBlock(ctx.filesCovered ?? [], ctx.verifiedReadRanges) +
    `NARROWED SCOPE: stay inside ${retryScopeLabel(spec.scope)} and report at most ${WORKER_MAX_FINDINGS} findings.\n` +
    `Fix the root cause of that failure and COMPLETE the task.`
  );
}

/**
 * Retry/recreate spec: same scope, failure reason attached, scope NARROWED.
 *
 * SA4E-445 fix #7: the retry brief was a near-copy of the original so the
 * worker re-read the same files and died the same way. This brief lists the
 * files already covered, caps the findings and states the scope again.
 */
export function buildRetrySpec(spec: WorkerSpec, failure: string, ctx: RetryContext = {}, accessMode?: 'read-only' | 'write'): WorkerSpec {
  const label = ctx.death ? 'recreate' : 'retry';
  return {
    role: spec.role,
    title: `${spec.title} (${label})`,
    ...(spec.scope ? { scope: spec.scope } : {}),
    attempt: ctx.attempt ?? (spec.attempt ?? 1) + 1,
    ...(spec.verifier ? { verifier: true } : {}),
    task: buildRetryTask(spec, failure, ctx),
    accessMode: accessMode ?? spec.accessMode,
  };
}

/** Re-export verifier spec from delegation-verifier-spec.ts. */
export {
  MAX_VERIFIER_INPUT_CHARS,
  hasFileLineCitation,
  capVerifierFindings,
  buildVerifierSpec,
} from './delegation-verifier-spec.js';

/** Re-export neutral retry spec from delegation-neutral-retry.ts. */
export { buildNeutralRetryTask, buildNeutralRetrySpec } from './delegation-neutral-retry.js';