/**
 * SA4E-445 A6 — resolve the id a peer tool received into a REAL task id.
 *
 * `peer_agents` exposes the worker TAB id (the coordinator has no other
 * handle). The coordinator then passed that tab id to `peer_wait` /
 * `peer_status` and got PEER_008 "Unknown peer task" — the wait failed and
 * the coordinator re-spawned the scope. The agent-run registry maps the tab
 * back to the task that was really created.
 *
 * SA4E-445 U1 (UAT 2026-11-28) — the SECOND PEER_008: the bounded task store
 * dropped a settled task before the coordinator read it, so the id was valid
 * but the task was gone. The run registry keeps the terminal state forever,
 * so a settled run answers the wait instead of failing it.
 */
import { getAgentRuns, type AgentRun } from './agent-runs.js';

/** The task id of the run that owns the given tab (the input when unknown). */
export function resolveTaskId(rawId: string): string {
  if (!rawId) return rawId;
  const byTab = getAgentRuns().getByTab(rawId);
  return byTab?.taskId ?? rawId;
}

/** The run that owns a task id OR a tab id (newest first). */
export function findRunByTaskOrTab(rawId: string): AgentRun | undefined {
  if (!rawId) return undefined;
  return getAgentRuns().list().find((run) => run.taskId === rawId || run.tabId === rawId);
}

/** True when the run already reached a terminal state. */
function isSettled(run: AgentRun): boolean {
  return run.state === 'finished' || run.state === 'dead' || run.state === 'cancelled';
}

/**
 * The archived answer of a task the bounded store already dropped.
 *
 * The run MUST belong to the caller (the same owner check as `bus.status` —
 * a non-owner keeps getting PEER_008, no existence oracle).
 */
export function archivedStatusOf(rawId: string, callerTabId: string): Record<string, unknown> | undefined {
  const run = findRunByTaskOrTab(rawId);
  if (!run || run.parentTabId !== callerTabId || !isSettled(run)) return undefined;
  return {
    taskId: run.taskId ?? run.tabId,
    toTabId: run.tabId,
    state: run.state === 'finished' ? 'completed' : 'failed',
    note: 'Task already settled and archived in findings index; use worker_findings_recall.',
  };
}
