/**
 * SA4E-445 — ONE worker of the BLOCKING parallel spawn (the flow).
 *
 * Moved out of tab-tools.ts so every file stays inside the 200-line budget
 * (the repo standard: ≤200 lines/file, ≤20 lines/function). The logic is
 * UNCHANGED — it is a move, split into small steps.
 *
 * SA4E-445 fix #7: the scope is claimed BEFORE the tab exists (a duplicate
 * scope never creates a tab), the claim is released on every failure path and
 * a late worker (blocking wait expired) keeps the scope owned until it ends.
 */
import { closeSpawnedWorker } from './tab-cleanup.js';
import { getAgentRuns, deathKindOf, normalizeScopeKey } from './agent-runs.js';
import { killWorkerRun } from './agent-run-claim.js';
import { recordWorkerFiles } from './agent-run-files.js';
import { collectExpiredWorker } from './expired-worker-collector.js';
import { claimWorkerScope } from './spawn-claim.js';
import { DEADLINE_SKIP_REASON, deadlineExpired, releaseUnspawnedScope } from './spawn-deadline.js';
import {
  collectEvidence, closeFinishedWorker, createWorkerTab,
  normalizeWorker, registerWorkerTab, resolveWorkerModel,
  type ParallelWorkerContext, type WorkerSession,
} from './spawn-parallel-setup.js';
import { dispatchWorkerTask, storeReply } from './spawn-parallel-dispatch.js';
import {
  fulfilledResult, rejectedResult, runningResult, skippedResult,
} from './spawn-parallel-results.js';
import { shouldCloseWorkerTab } from './spawn-worker-tab-policy.js';
import type { ParallelWorkerResult, SendResult } from './types.js';
import type { NormalizedWorker, SpawnWorkerSpec } from './spawn-types.js';

/** Attach the late-result collector to a worker whose blocking wait expired. */
function attachLateCollector(
  ctx: ParallelWorkerContext,
  worker: SpawnWorkerSpec,
  w: NormalizedWorker,
  session: WorkerSession,
  taskId: string,
  tabId: string,
): void {
  if (!ctx.collectLate) return;
  void collectExpiredWorker({
    bus: ctx.bus, callerTabId: ctx.callerTabId, workspaceRoot: ctx.workspaceRoot,
    workerTabId: tabId, taskId, role: w.role,
    title: w.title, hints: worker, headless: w.headless, tabManager: ctx.tabManager,
    runId: session.runId,
  });
}

/** The blocking wait expired: the child LIVES — collect its result later. */
function handleExpiredWorker(
  ctx: ParallelWorkerContext,
  worker: SpawnWorkerSpec,
  w: NormalizedWorker,
  session: WorkerSession,
  sendResult: SendResult,
  evidenceIds: string[],
): ParallelWorkerResult {
  const tabId = session.spawned?.tabId;
  if (!tabId) {
    // SA4E-445: no tab → the run must be released, else the scope stays locked.
    killWorkerRun(session.runId, 'the worker tab vanished');
    return rejectedResult(w, session.runId, session.scope, worker, 'the worker tab vanished', evidenceIds, 'unknown');
  }
  attachLateCollector(ctx, worker, w, session, sendResult.taskId, tabId);
  getAgentRuns().update(session.runId, { taskId: sendResult.taskId, state: 'running' });
  return runningResult(w, session.runId, session.scope, worker, sendResult, evidenceIds, tabId);
}

/** The worker DIED: record the files it read + the death (the parent recreates it once). */
function handleDeadWorker(
  session: WorkerSession,
  w: NormalizedWorker,
  worker: SpawnWorkerSpec,
  message: string,
  evidenceIds: string[],
): ParallelWorkerResult {
  recordWorkerFiles(session.runId, session.spawned?.tabId ?? '', session.wsRoot ?? '');
  getAgentRuns().markDead(session.runId, deathKindOf(message), message);
  return rejectedResult(w, session.runId, session.scope, worker, message, evidenceIds, session.spawned?.tabId ?? 'unknown');
}

/** The worker delivered its report: record the files it read + close the run. */
function handleFulfilledWorker(
  session: WorkerSession,
  w: NormalizedWorker,
  worker: SpawnWorkerSpec,
  sendResult: SendResult,
  evidenceIds: string[],
): ParallelWorkerResult {
  const tabId = session.spawned?.tabId ?? 'unknown';
  recordWorkerFiles(session.runId, tabId, session.wsRoot ?? '', sendResult.reply ?? '');
  // SA4E-445 Z5: the claim-check pointer of the brief travels with the result.
  const taskKbId = getAgentRuns().get(session.runId)?.taskKbId ?? null;
  getAgentRuns().markFinished(session.runId);
  return fulfilledResult(w, session.runId, session.scope, worker, sendResult, evidenceIds, tabId, taskKbId);
}

/** Run ONE claimed worker: spawn → dispatch → bookkeeping → result. */
async function runClaimedWorker(
  ctx: ParallelWorkerContext,
  worker: SpawnWorkerSpec,
  w: NormalizedWorker,
  session: WorkerSession,
): Promise<ParallelWorkerResult> {
  const model = resolveWorkerModel(ctx, worker, w);
  const spawned = await createWorkerTab(ctx, w, worker, model);
  session.spawned = spawned;
  registerWorkerTab(ctx, w, worker, model, spawned, session);
  const sendResult = await dispatchWorkerTask(ctx, w, worker, spawned, session);
  const evidenceIds = collectEvidence(spawned, session.wsRoot);
  await storeReply(ctx, worker, w, sendResult, session, sendResult.taskId);
  const waitExpired = sendResult.error?.code === 'PEER_006';
  if (shouldCloseWorkerTab(waitExpired, w.headless)) await closeFinishedWorker(ctx, session);
  if (waitExpired) return handleExpiredWorker(ctx, worker, w, session, sendResult, evidenceIds);
  if (sendResult.error) return handleDeadWorker(session, w, worker, sendResult.error.message, evidenceIds);
  return handleFulfilledWorker(session, w, worker, sendResult, evidenceIds);
}

/** The worker CRASHED during spawn: record the death + close its tab. */
async function handleCrash(
  ctx: ParallelWorkerContext,
  worker: SpawnWorkerSpec,
  w: NormalizedWorker,
  session: WorkerSession,
  err: unknown,
): Promise<ParallelWorkerResult> {
  const tabId = session.spawned?.tabId;
  const message = err instanceof Error ? err.message : String(err);
  // SA4E-445 AA2: the REAL death is recorded FIRST — the tab teardown writes
  // `dead: "tab closed"`, and `markDead` is idempotent, so closing first
  // swallowed the true error (PEER_010) and the parent saw "tab closed".
  getAgentRuns().markDead(session.runId, deathKindOf(message), message);
  if (tabId) await closeSpawnedWorker(ctx.bus, ctx.tabManager, tabId, session.wsRoot);
  return rejectedResult(w, session.runId, session.scope, worker, message, [], tabId ?? 'unknown');
}

/**
 * SA4E-445 fix #9 — the DEADLINE GATE of one parallel worker.
 *
 * Returns the skip result when the delegation deadline has passed (the worker
 * must NOT start) and undefined when the worker may run. `runId` (when given)
 * is the claim that must be released: the worker was never spawned, so the
 * scope must stay free.
 */
function deadlineSkip(
  ctx: ParallelWorkerContext,
  w: NormalizedWorker,
  worker: SpawnWorkerSpec,
  scope: string,
  runId?: string,
): ParallelWorkerResult | undefined {
  if (!deadlineExpired(ctx.deadlineAt)) return undefined;
  if (runId) releaseUnspawnedScope(runId);
  return skippedResult(w, DEADLINE_SKIP_REASON, scope, worker);
}

/** Run ONE claimed worker: the tab + the dispatch + the bookkeeping. */
async function runClaimed(
  ctx: ParallelWorkerContext,
  worker: SpawnWorkerSpec,
  w: NormalizedWorker,
  session: WorkerSession,
): Promise<ParallelWorkerResult> {
  try {
    return await runClaimedWorker(ctx, worker, w, session);
  } catch (err) {
    return await handleCrash(ctx, worker, w, session, err);
  }
}

/** Run ONE worker of the blocking parallel spawn. */
export async function runParallelWorker(
  ctx: ParallelWorkerContext,
  worker: SpawnWorkerSpec,
): Promise<ParallelWorkerResult> {
  const w = normalizeWorker(worker);
  // SA4E-445 fix #9: the deadline may pass before this worker's slot starts —
  // NO tab is created and NO scope is claimed (nothing to release).
  const skipped = deadlineSkip(ctx, w, worker, normalizeScopeKey(worker.scope ?? ''));
  if (skipped) return skipped;
  const claim = claimWorkerScope(worker, w.role, w.title, ctx.callerTabId);
  if (!claim.ok) return skippedResult(w, claim.reason, claim.scope, worker);
  // The deadline may pass between the claim and the tab — release the claim.
  const late = deadlineSkip(ctx, w, worker, claim.scope, claim.runId);
  if (late) return late;
  return await runClaimed(ctx, worker, w, { runId: claim.runId, scope: claim.scope });
}
