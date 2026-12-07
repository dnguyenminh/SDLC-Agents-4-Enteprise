/**
 * SA4E-445 — the SETTLE step of the async spawn: turn the settled task
 * states into the summary lines of the coordinator.
 *
 * Split out of spawn-async-finalize.ts (PHẦN 16 — the size gate: that file
 * was at 204 lines). The public API of spawn-async-finalize.ts is unchanged.
 */
import { formatFindingsIndex } from './worker-findings-kb.js';
import { sessionStatusResolver } from './worker-findings-status.js';
import { storeWorkerFindings } from './worker-findings-store.js';
import { emitReplyEnvelope } from './reply-envelope-emitter.js';
import { getAgentRuns } from './agent-runs.js';
import { verifiedFindingsCount } from './verified-findings-store.js';
import { guidanceForFailure } from './failure-category.js';
import { finishWorkerRun, killWorkerRun } from './agent-run-claim.js';
import { recordWorkerFiles } from './agent-run-files.js';
import type { PeerBus } from './bus.js';
import type { AsyncWorkerTask } from './spawn-async-types.js';

/** The settled state of one async task. */
export type SettledTask = PromiseSettledResult<{ state: string; error?: { message?: string }; reply?: string }>;

/** The outcome of ONE settled async worker. */
export type SettleOutcome = { kind: 'ok' | 'dead' | 'running'; line: string };

/** The outcome of the settled async workers (the summary lines + the count). */
export interface AsyncOutcome {
  ok: number;
  lines: string[];
  /** The workers that are STILL RUNNING (their tab must stay alive). */
  running: AsyncWorkerTask[];
}

/** The short tab id of one worker (the 1-1 correlation key). */
function tabTag(t: AsyncWorkerTask): string {
  return `tab:${(t.workerId || '?').slice(0, 8)}`;
}

/** The one status line of an async worker (success / death / gap). */
function workerLine(t: AsyncWorkerTask, state: string, reason?: string): string {
  if (state === 'completed') {
    const reply = reason ?? '';
    return reply ? `- ${t.role} (${t.title}) [${tabTag(t)}]: ${reply}` : `- ${t.role} (${t.title}) [${tabTag(t)}]: GAP — no findings returned`;
  }
  // SA4E-445 Bug #2: carry the retry decision with the failure — the UAT
  // coordinator saw only "session turn failed" and wrongly concluded the
  // ROLE was a governance problem instead of a worker-side doom loop.
  const guidance = guidanceForFailure(reason ?? '');
  // SA4E-445 fix #7: the agent DIED — its tab was closed and its scope was
  // RELEASED, so the parent may recreate it ONCE (the death budget stops a
  // continuous death loop). The model must know it may re-spawn it.
  // The '·' marker keeps the '↳' line exclusive to the failure CATEGORY.
  const recreate = '\n  · The agent died — its tab is closed and its scope is free. '
    + 'You may RECREATE it ONCE with a narrowed scope (the death budget stops a loop).';
  return `- ${t.role} (${t.title}) [${tabTag(t)}]: FAILED — ${reason ?? 'unknown'}${guidance ? `\n  ↳ ${guidance}` : ''}${recreate}`;
}

/** The line of a worker that is STILL RUNNING (the budget expired, not the worker). */
function runningLine(t: AsyncWorkerTask): string {
  return `- ${t.role} (${t.title}) [${tabTag(t)}]: STILL RUNNING — the delegation budget expired; `
    + 'its result is collected in the background (the scope stays owned).';
}

/** The failure reason of one settled async task. */
function failureReason(r: SettledTask): string {
  if (r.status === 'fulfilled') return r.value.error?.message ?? `state=${r.value.state}`;
  return r.reason instanceof Error ? r.reason.message : String(r.reason);
}

/** Store the findings of one completed async worker. */
async function storeAsyncFindings(
  callerTabId: string,
  workspaceRoot: string,
  t: AsyncWorkerTask,
  reply: string,
  bus: PeerBus,
): Promise<string> {
  if (!reply) return `- ${t.role} (${t.title}): GAP — no findings returned`;
  const run = getAgentRuns().get(t.runId ?? '');
  // SA4E-445 Z5: the index row carries the claim-check pointers + the Z3
  // counter, and the envelope is emitted for the UI hydration plane.
  const entry = await storeWorkerFindings(callerTabId, workspaceRoot, {
    round: t.round,
    isVerifier: t.isVerifier === true,
    taskKbId: run?.taskKbId ?? null,
    verifiedCount: verifiedFindingsCount(callerTabId, workspaceRoot, t.workerId),
  }, t.role, t.title, reply, t.workerId);
  await emitReplyEnvelope({
    bus, parentTabId: callerTabId, workerTabId: t.workerId,
    taskId: t.taskId ?? '', runId: t.runId ?? '', status: 'completed', entry,
    workspaceRoot, text: reply,
  });
  if (!entry) return `- ${t.role} (${t.title}): GAP — no findings returned`;
  // SA4E-445 PHẦN 16 (`II3`): the row carries the machine-readable facts
  // (`declared` + `STATUS`) so the coordinator COPIES them, never re-derives.
  return formatFindingsIndex([entry], sessionStatusResolver(callerTabId, workspaceRoot));
}

/** The completed branch of the settle step (the run is closed, the findings stored). */
async function settleCompletedWorker(
  callerTabId: string, workspaceRoot: string, t: AsyncWorkerTask, reply: string, bus: PeerBus,
): Promise<SettleOutcome> {
  // SA4E-445 fix #7: the files the worker really read feed the retry brief.
  recordWorkerFiles(t.runId, t.workerId, workspaceRoot, reply);
  finishWorkerRun(t.runId);
  return { kind: 'ok', line: await storeAsyncFindings(callerTabId, workspaceRoot, t, reply, bus) };
}

/** The DEAD branch of the settle step (the run is closed, the death recorded). */
function settleDeadWorker(workspaceRoot: string, t: AsyncWorkerTask, r: SettledTask): SettleOutcome {
  const reason = failureReason(r);
  // SA4E-445 fix #7: a dead worker still read files — the recreate brief must
  // not send it back to the same files.
  recordWorkerFiles(t.runId, t.workerId, workspaceRoot);
  killWorkerRun(t.runId, reason);
  return { kind: 'dead', line: workerLine(t, 'failed', reason) };
}

/** The line + the run-state transition of ONE settled async worker. */
async function settleOneAsyncWorker(
  callerTabId: string, workspaceRoot: string, t: AsyncWorkerTask, r: SettledTask, bus: PeerBus,
): Promise<SettleOutcome> {
  // SA4E-445: awaitTerminal ALWAYS resolves (even for failed/cancelled/timeout
  // tasks), so "fulfilled" ≠ succeeded — check the task state and surface the
  // real error, else failures were reported as empty "succeeded" summaries.
  if (r.status === 'fulfilled' && r.value.state === 'completed') {
    return settleCompletedWorker(callerTabId, workspaceRoot, t, r.value.reply ?? '', bus);
  }
  // SA4E-445 fix #7: the wait expired while the child was ALIVE — the worker
  // is STILL RUNNING, it is NOT dead (never report a live worker as failed).
  if (r.status === 'fulfilled' && r.value.state !== 'failed' && r.value.state !== 'cancelled') {
    return { kind: 'running', line: runningLine(t) };
  }
  return settleDeadWorker(workspaceRoot, t, r);
}

/** Turn the settled task states into the summary lines. */
export async function processAsyncResults(
  callerTabId: string,
  workspaceRoot: string,
  tasks: AsyncWorkerTask[],
  results: SettledTask[],
  bus: PeerBus,
): Promise<AsyncOutcome> {
  const lines: string[] = [];
  const running: AsyncWorkerTask[] = [];
  let ok = 0;
  for (let i = 0; i < tasks.length; i++) {
    const settled = await settleOneAsyncWorker(callerTabId, workspaceRoot, tasks[i], results[i], bus);
    if (settled.kind === 'ok') ok++;
    if (settled.kind === 'running') running.push(tasks[i]);
    lines.push(settled.line);
  }
  return { ok, lines, running };
}
