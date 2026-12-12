/**
 * SA4E-445 — the ASYNC report delivery: ONE consolidated summary to the parent.
 *
 * Extracted from spawn-async-finalize.ts (fix #7) so every file stays inside
 * the 200-line budget.
 */
import { closeSpawnedWorker } from './tab-cleanup.js';
import { pendingInfo, clearChildren } from './worker-children.js';
import { enqueueContinuation } from './continuation-task.js';
import { setSessionHostToolGate } from '../session-host/registry.js';
import { WORKER_FINDINGS_CITATION_CONTRACT, WORKER_FINDINGS_VERIFY_DIRECTIVE, WORKER_SCOPE_TABLE_CONTRACT } from './findings-directive.js';
import { coordinatorClosingDirective, coordinatorLanguageLine } from './coordinator-language.js';
import { formatUnscannedDirsLine } from './delegation-unscanned-dirs.js';
import { readUnscannedDirs } from './delegation-unscanned-dirs-store.js';
import type { PeerBus } from './bus.js';
import type { PeerTabManager } from './tab-types.js';
import type { AsyncWorkerTask } from './spawn-async-types.js';

/** The contract parts of the async summary (the directives + the REAL gaps). */
function summaryContracts(languageLine?: string, dirsLine?: string, closingLine?: string): string[] {
  return [
    WORKER_FINDINGS_VERIFY_DIRECTIVE,
    // SA4E-445 Vòng 2.5: the language line (a Vietnamese request ⇒ a
    // Vietnamese report) — the 16K coordinator ignored rule (7) of the
    // directive and wrote the r2 report in English.
    languageLine ?? '',
    // SA4E-445 PHẦN 16 (`II3`/`II4`): the same scope-table contract as the
    // blocking path — the coordinator COPIES the scope rows, it never
    // re-derives them from the prose.
    WORKER_SCOPE_TABLE_CONTRACT,
    // SA4E-445 Vòng 2 (P0): the same citation contract as the blocking path —
    // the `[CONFIRMED]` line carries its `file:line` ON THE SAME LINE and NO
    // `verified:true` entry of the index is dropped.
    WORKER_FINDINGS_CITATION_CONTRACT,
    dirsLine ?? '',
    // SA4E-445 vá 4 (mục 4a): the CLOSING directive is the LAST line — the
    // 16K coordinator ignored the language line in the middle of the summary.
    closingLine ?? '',
  ];
}

/**
 * The consolidated summary of one async round.
 *
 * SA4E-445 UAT-7e010c33 (U1): the UNSCANNED DIRS line is injected before the
 * closing line — the coordinator names a REAL gap instead of inventing a
 * service/file/migration name.
 */
export function buildAsyncSummary(
  ok: number, total: number, lines: string[], languageLine?: string, closingLine?: string,
  unscannedDirs: readonly string[] = [],
): string {
  const dirsLine = formatUnscannedDirsLine(unscannedDirs);
  const parts = [
    `[Workers finished] ${ok}/${total} succeeded.\n${lines.join('\n')}`,
    ...summaryContracts(languageLine, dirsLine, closingLine),
  ];
  return parts.filter((part) => part !== '').join('\n\n');
}

/** Inject the summary as a CONTINUATION self-turn (the caller is a coordinator). */
async function continueCoordinator(
  callerTabId: string,
  bus: PeerBus,
  workspaceRoot: string,
  summary: string,
  originalTaskId: string | undefined,
): Promise<void> {
  clearChildren(callerTabId);
  // SA4E-445: the continuation MUST see the full tool set (final synthesis may
  // read/grep). The tracker applier is fire-and-forget — await the host gate
  // open here so the restored allowlist is active before the turn dispatches.
  await setSessionHostToolGate(workspaceRoot, callerTabId, false).catch(() => false);
  // SA4E-445: only link the continuation when the parent task is known —
  // an empty id would create a task that can never complete its parent.
  enqueueContinuation(bus, callerTabId, summary, originalTaskId ?? '');
}

/** Send the consolidated summary to the parent (continuation or direct send). */
export async function sendSummary(
  callerTabId: string,
  bus: PeerBus,
  tasks: AsyncWorkerTask[],
  workspaceRoot: string,
  summary: string,
): Promise<void> {
  // SA4E-445: if W is a coordinator awaiting these children → inject the
  // summary as a CONTINUATION self-turn so W synthesizes its final report.
  // Otherwise (top-level caller) → send the summary to W as before.
  const info = pendingInfo(callerTabId);
  const sender = tasks[0]?.workerId;
  if (info) {
    await continueCoordinator(callerTabId, bus, workspaceRoot, summary, info.originalTaskId);
  } else if (sender && sender !== callerTabId) {
    try { await bus.send(sender, callerTabId, summary, 'async', 'agent'); } catch { /* best-effort */ }
  }
}

/** Close the worker tabs that reached a terminal state. */
async function closeTerminalWorkers(
  bus: PeerBus,
  tasks: AsyncWorkerTask[],
  running: AsyncWorkerTask[],
  tabManager: PeerTabManager | undefined,
  workspaceRoot: string,
): Promise<void> {
  // SA4E-445 fix #7: a STILL RUNNING worker keeps its tab (closing it would kill
  // the work); only the terminal workers are released.
  const alive = new Set(running.map((t) => t.workerId));
  for (const t of tasks) {
    if (alive.has(t.workerId)) continue;
    await closeSpawnedWorker(bus, tabManager, t.workerId, workspaceRoot);
  }
}

/** Deliver the consolidated summary to the parent and close the worker tabs. */
export async function deliverSummary(
  callerTabId: string,
  bus: PeerBus,
  tasks: AsyncWorkerTask[],
  tabManager: PeerTabManager | undefined,
  workspaceRoot: string,
  ok: number,
  lines: string[],
  running: AsyncWorkerTask[] = [],
): Promise<void> {
  const summary = buildAsyncSummary(
    ok, tasks.length, lines, coordinatorLanguageLine(callerTabId), coordinatorClosingDirective(callerTabId),
    readUnscannedDirs(workspaceRoot, callerTabId),
  );
  await sendSummary(callerTabId, bus, tasks, workspaceRoot, summary);
  await closeTerminalWorkers(bus, tasks, running, tabManager, workspaceRoot);
}
