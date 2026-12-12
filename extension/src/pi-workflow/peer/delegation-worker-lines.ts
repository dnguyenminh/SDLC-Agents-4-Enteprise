/**
 * SA4E-445 PHẦN 16 — the per-worker STATUS LINES of the coordinator summary.
 *
 * (Split out of delegation-summary.ts: that file was at 188 lines — the repo
 * standard keeps every file inside 200 — and `II3`/`II4` needed room for the
 * scope status.)
 *
 * THE CONTRACT: every line states the FACTS, never an interpretation.
 * A scope that declared findings but was never verified is `UNVERIFIED` — the
 * coordinator must not turn it into a gap candidate nor into a confirmed
 * defect (UAT 2026-12-01: 3 of 8 rows of the final table were wrong).
 */
import type { ParallelWorkerResult } from './types.js';
import type { WorkerFindingIndexEntry } from '../session-host/worker-findings-types.js';
import { formatFindingsIndex } from './worker-findings-kb.js';
import { scopeStatus } from './worker-findings-status.js';
import { guidanceForFailure } from './failure-category.js';
import {
  classifyWorkerResult, hasRealFindings, snippet, unwrapPeerReply,
} from './delegation-rounds.js';
import type { WorkerSpec } from './delegation-types.js';

/**
 * The index row of ONE worker run.
 *
 * SA4E-445 Z5: the correlation is 1-1 on the worker TAB id. The old
 * heuristic (scope + round) mixed up two workers of the same round and the
 * coordinator blamed the WRONG author (#650296 in session `dae4bff9`).
 */
function indexRowFor(
  spec: WorkerSpec,
  round: number,
  index: readonly WorkerFindingIndexEntry[],
  workerTabId?: string,
): WorkerFindingIndexEntry | undefined {
  if (workerTabId && workerTabId !== 'skipped' && workerTabId !== 'unknown') {
    const byTab = [...index].reverse().find((e) => e.workerTabId === workerTabId);
    if (byTab) return byTab;
  }
  return [...index].reverse().find((e) => e.scope === spec.title && e.round === round);
}

/** The short tab tag of one worker (`tab:xxxxxxxx`). */
function tabTag(workerTabId?: string): string {
  if (!workerTabId || workerTabId === 'skipped' || workerTabId === 'unknown') return '';
  return `tab:${workerTabId.slice(0, 8)}`;
}

/**
 * Append the worker tab tag to a status line.
 *
 * SA4E-445 Z5: the tag goes at the END of the line — the line PREFIX
 * (`- <title> — DEAD (attempt N):`) is a stable contract the coordinator (and
 * the routing scripts) parse; the tag is an ADDITION, never a reordering.
 */
function withTab(line: string, tag: string): string {
  return tag ? `${line} [${tag}]` : line;
}

/** The DEAD line of a worker run (the coordinator sees WHAT to change). */
function deadLine(spec: WorkerSpec, res: ParallelWorkerResult | undefined, tag = ''): string {
  // SA4E-445 Bug #2: the category alone is not enough — the coordinator is
  // told WHAT to change before retrying (a doom loop is not a role problem).
  const guidance = guidanceForFailure(res?.error ?? '');
  const attempt = res?.attempt ?? spec.attempt ?? 1;
  // SA4E-445 fix #7: the agent died — its tab is closed and its scope is free,
  // so the coordinator may recreate it ONCE with a narrowed scope (the death
  // budget stops a loop).
  // The '·' marker keeps the '↳' line exclusive to the failure CATEGORY.
  const recreate = '\n  · The agent died — its tab is closed and its scope is free. '
    + 'You may RECREATE it ONCE with a narrowed scope (the death budget stops a loop).';
  const head = `- ${spec.title} — DEAD (attempt ${attempt}): ${snippet(res?.error ?? 'no result', 200)}`;
  return `${withTab(head, tag)}${guidance ? `\n  ↳ ${guidance}` : ''}${recreate}`;
}

/** The reason without the status prefix the gap round already put in it. */
function reasonOf(error: string): string {
  return error.replace(/^(?:UNVERIFIED|GAP) — /, '');
}

/**
 * SA4E-445 PHẦN 16 (`II4`) — the line of a worker that never ran.
 *
 * A skipped VERIFIER is NOT a gap: the findings exist, nobody checked them.
 * The coordinator must report the scope as `UNVERIFIED` — never as a gap
 * candidate and never as a confirmed defect.
 */
function skippedLine(spec: WorkerSpec, res: ParallelWorkerResult | undefined, tag: string): string {
  const raw = res?.error ?? 'scope owned by another live agent';
  if (spec.verifier) return withTab(`- ${spec.title} — UNVERIFIED (${reasonOf(raw)})`, tag);
  return withTab(`- ${spec.title} — SKIPPED (${snippet(raw, 160)})`, tag);
}

/** One status line per worker run: pointer to its KB findings, or the gap. */
/**
 * The line of a worker whose result IS in the findings index.
 *
 * SA4E-445 PHẦN 17 (P0-2): the INDEX ROW decides — never the prose.
 * The old order (`hasRealFindings(snippet(output))` FIRST) broke twice:
 *   1. a scope that declared `FINDINGS: 0` was labelled GAP — the scope WAS
 *      covered, the worker found nothing (the index knows that: NO FINDINGS);
 *   2. `snippet` caps the reply at 1.200 chars, so a longer report LOST its
 *      `FINDINGS: <n>` sentinel and the row could be labelled GAP although
 *      the index holds the facts (declared count + status).
 */
function indexedLine(
  spec: WorkerSpec,
  round: number,
  index: readonly WorkerFindingIndexEntry[],
  res: ParallelWorkerResult | undefined,
): string | undefined {
  const row = indexRowFor(spec, round, index, res?.workerId);
  if (!row) return undefined;
  return formatFindingsIndex([row], (e) => scopeStatus(e, index));
}

function workerLine(
  spec: WorkerSpec,
  round: number,
  res: ParallelWorkerResult | undefined,
  index: readonly WorkerFindingIndexEntry[],
): string {
  const outcome = classifyWorkerResult(res);
  const tag = tabTag(res?.workerId);
  // SA4E-445 fix #7: a live worker is NOT a failure — reporting it as FAILED
  // is what made the coordinator conclude "every scope failed" while three
  // workers were still reviewing (UAT 2026-11-27).
  if (outcome === 'running') {
    const line = `- ${spec.title} — STILL RUNNING (task ${res?.taskId ?? '?'}) — the result is collected automatically; do NOT re-spawn this scope.`;
    return withTab(line, tag);
  }
  if (outcome === 'skipped') return skippedLine(spec, res, tag);
  if (outcome === 'dead') return deadLine(spec, res, tag);
  const indexed = indexedLine(spec, round, index, res);
  if (indexed) return indexed;
  // No row: the report was never stored — fall back to the prose heuristic.
  // P1: an empty worker is a GAP (uncovered scope), never a silent success.
  if (!hasRealFindings(snippet(unwrapPeerReply(res?.output ?? '')))) {
    return withTab(`- ${spec.title} — GAP (no findings returned; scope uncovered)`, tag);
  }
  return withTab(`- ${spec.title} — GAP (findings not stored in KB)`, tag);
}

export { workerLine };
