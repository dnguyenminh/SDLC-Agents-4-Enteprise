/**
 * SA4E-445 — the ASYNC worker creation (one worker per scope claim).
 *
 * Extracted from spawn-async.ts (fix #7) so every file stays inside the
 * 200-line budget. The scope ownership is enforced HERE: the claim happens
 * BEFORE the tab exists, so the same scope can never be reviewed twice in
 * parallel (UAT 2026-11-27: qa R1 and qa R2 reviewed e2e/src concurrently).
 *
 * The claim is a LOCK: it must be released on EVERY terminal path. A failure
 * AFTER the claim (tab creation, brief generation, dispatch) releases it here
 * (releaseFailedSpawn) — otherwise the scope stays owned forever and neither
 * the parent (recreate once) nor a later legitimate review can claim it.
 */
import { claimWorkerRun, killWorkerRun } from './agent-run-claim.js';
import { closeSpawnedWorker } from './tab-cleanup.js';
import { prepareAsyncWorker, resolveWorkerModel, toPendingSend } from './spawn-async-prepare.js';
import { type BriefLlm } from './subagent-prompt.js';
import type {
  AsyncSpawnContext, AsyncSpawnOutcome, AsyncWorkerContext, AsyncWorkerSpec, PendingAsyncSend,
} from './spawn-async-types.js';
import type { PeerBus } from './bus.js';
import type { PeerTabManager } from './tab-types.js';

/** The scope ownership refused this worker (it must NOT be spawned). */
export class DuplicateScopeError extends Error {
  constructor(readonly reason: string) {
    super(reason);
    this.name = 'DuplicateScopeError';
  }
}

/** Claim the scope of one worker (the exclusive ownership gate). */
function claimAsyncScope(
  worker: AsyncWorkerSpec,
  role: string,
  title: string,
  callerTabId: string,
): { runId: string } {
  const claim = claimWorkerRun({
    scope: worker.scope, role, title, parentTabId: callerTabId,
    round: worker.round ?? 1, attempt: worker.attempt ?? 1, isVerifier: worker.isVerifier === true,
  });
  if (!claim.ok) throw new DuplicateScopeError(claim.reason);
  return { runId: claim.runId };
}

/**
 * SA4E-445 fix #7 — release the claim when the spawn fails AFTER the claim.
 *
 * The claim happens BEFORE the tab exists. If the tab creation, the brief or
 * the dispatch throws, the run would stay 'spawning'/'running' FOREVER and
 * the scope would be locked: neither the parent (recreate once) nor a later
 * legitimate review of that scope could ever claim it (DUPLICATE_SCOPE).
 */
async function releaseFailedSpawn(
  runId: string,
  tabId: string | undefined,
  bus: PeerBus,
  tabManager: PeerTabManager | undefined,
  workspaceRoot: string,
  reason: string,
): Promise<void> {
  if (tabId) await closeSpawnedWorker(bus, tabManager, tabId, workspaceRoot);
  killWorkerRun(runId, reason);
}

/** The identity of ONE async worker (role, task, title). */
function workerIdentity(worker: AsyncWorkerSpec): { role: string; task: string; title: string } {
  const role = worker.role?.trim() ?? '';
  return { role, task: worker.task?.trim() ?? '', title: worker.title?.trim() || role };
}

/** Dispatch the prepared worker (the sequential mode only queues the send). */
async function dispatchAsyncWorker(
  ctx: { callerTabId: string },
  tabId: string,
  brief: string,
  pending: PendingAsyncSend,
  bus: PeerBus,
  images: import('../session-host/types.js').TurnImage[] | undefined,
  sequential: boolean,
): Promise<{ taskId: string; pending: PendingAsyncSend }> {
  if (sequential) return { taskId: '', pending };
  // SA4E-445 Z5/AA2: the claim-check POINTER travels with the task (the child
  // hydrates the FULL brief from the KB/disk before its first model call). The
  // FULL brief never travels through the bus — it blew PEER_010 (16K limit).
  const sendResult = await bus.send(ctx.callerTabId, tabId, pending.wireMessage ?? brief, 'async', 'agent', images, undefined, undefined, {
    taskKbId: pending.taskKbId,
    ...(pending.localTaskPath ? { localTaskPath: pending.localTaskPath } : {}),
    uiPreview: brief,
  });
  return { taskId: sendResult.taskId, pending };
}

/** Spawn + dispatch ONE async worker (the tab exists, the claim is held). */
export async function spawnOneAsyncWorker(
  worker: AsyncWorkerSpec, bus: PeerBus,
  ctx: AsyncWorkerContext,
  tabManager: PeerTabManager | undefined, llm: BriefLlm | undefined,
  images: import('../session-host/types.js').TurnImage[] | undefined, sequential: boolean,
): Promise<{ taskId: string; pending: PendingAsyncSend }> {
  const { role, task, title } = workerIdentity(worker);
  const { runId } = claimAsyncScope(worker, role, title, ctx.callerTabId);
  let tabId: string | undefined;
  try {
    const prepared = await prepareAsyncWorker(worker, bus, ctx, tabManager, llm, role, task, runId);
    tabId = prepared.tabId;
    const pending = toPendingSend(tabId, prepared.brief, worker, role, title, runId, prepared.taskRef);
    return await dispatchAsyncWorker(ctx, tabId, prepared.brief, pending, bus, images, sequential);
  } catch (err) {
    await releaseFailedSpawn(runId, tabId, bus, tabManager, ctx.workspaceRoot, String(err));
    throw err;
  }
}

/** Record ONE spawned worker into the outcome (the parallel or the sequential row). */
function recordSpawnedWorker(
  worker: AsyncWorkerSpec, role: string, title: string,
  one: { taskId: string; pending: PendingAsyncSend },
  outcome: AsyncSpawnOutcome, sequential: boolean,
): void {
  outcome.spawnedIds.push(one.pending.tabId);
  if (sequential) outcome.pendingSends.push(one.pending);
  else outcome.tasks.push({
    workerId: one.pending.tabId, role, title, taskId: one.taskId,
    timeoutMs: worker.timeoutMs, round: worker.round, isVerifier: worker.isVerifier, runId: one.pending.runId,
  });
}

/** Spawn ONE worker into the outcome (a refused scope is SKIPPED, not a failure). */
async function spawnOneWorkerIntoOutcome(
  worker: AsyncWorkerSpec, bus: PeerBus,
  ctx: AsyncSpawnContext,
  tabManager: PeerTabManager | undefined, llm: BriefLlm | undefined,
  images: import('../session-host/types.js').TurnImage[] | undefined, sequential: boolean,
  outcome: AsyncSpawnOutcome,
): Promise<void> {
  const { role, title } = workerIdentity(worker);
  try {
    const one = await spawnOneAsyncWorker(
      worker, bus, { ...ctx, model: ctx.model(worker) }, tabManager, llm, images, sequential,
    );
    recordSpawnedWorker(worker, role, title, one, outcome, sequential);
  } catch (err) {
    // SA4E-445 fix #7: a scope owned by a live agent is REFUSED, not a failure.
    if (!(err instanceof DuplicateScopeError)) throw err;
    outcome.skipped.push({ role, title, reason: err.reason });
  }
}

/**
 * SA4E-445 fix #7 — release the runs of the workers spawned BEFORE the failure.
 *
 * The mid-loop failure closes the tabs of the already-spawned workers, but
 * their runs would stay 'running' FOREVER — their scopes would stay locked
 * (DUPLICATE_SCOPE for every later attempt). The run must die with its tab.
 */
function releaseSpawnedRuns(outcome: AsyncSpawnOutcome, reason: string): void {
  const runIds = [
    ...outcome.tasks.map((t) => t.runId),
    ...outcome.pendingSends.map((s) => s.runId),
  ];
  for (const runId of runIds) killWorkerRun(runId, reason);
}

/** Spawn + dispatch every async worker (the scope claim happens per worker). */
export async function spawnAsyncWorkers(
  workers: AsyncWorkerSpec[], bus: PeerBus,
  ctx: AsyncSpawnContext,
  tabManager: PeerTabManager | undefined, llm: BriefLlm | undefined,
  images: import('../session-host/types.js').TurnImage[] | undefined, sequential: boolean,
): Promise<AsyncSpawnOutcome> {
  const outcome: AsyncSpawnOutcome = { tasks: [], skipped: [], pendingSends: [], spawnedIds: [] };
  try {
    for (const worker of workers) {
      await spawnOneWorkerIntoOutcome(worker, bus, ctx, tabManager, llm, images, sequential, outcome);
    }
  } catch (err) {
    // Spawn/dispatch failed mid-loop: finalizeAsyncWorkers never runs, so close what exists.
    for (const id of outcome.spawnedIds) await closeSpawnedWorker(bus, tabManager, id, ctx.workspaceRoot);
    // SA4E-445 fix #7: the closed workers must release their scopes too.
    releaseSpawnedRuns(outcome, String(err));
    throw err;
  }
  return outcome;
}

/** Resolve the model of every worker (the coordinator's REAL model). */
export function workerModelResolver(
  workspaceRoot: string,
  callerFallback?: string,
): (w: AsyncWorkerSpec) => string {
  return (w: AsyncWorkerSpec) => resolveWorkerModel(w, workspaceRoot, callerFallback);
}
