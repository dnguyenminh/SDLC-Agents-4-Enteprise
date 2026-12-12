/**
 * SA4E-445 — the DISPATCH half of ONE worker of the blocking parallel spawn.
 *
 * Split out of `spawn-parallel-setup.ts` so every file stays inside the
 * 200-line budget and every function inside the 20-line budget (the repo
 * standard). The logic is UNCHANGED — it is a move.
 *
 * Two responsibilities live here:
 *   1. `dispatchWorkerTask` — the brief is persisted (KB + disk) and only the
 *      claim-check POINTER travels through the bus (SA4E-445 Z5 + AA2);
 *   2. `storeReply` — the worker's answer goes to the KB + the UI envelope.
 */
import { generateSubagentBrief } from './subagent-prompt.js';
import { claimWorkerTask, buildWireTaskPointer } from './spawn-task-claim.js';
import { emitReplyEnvelope } from './reply-envelope-emitter.js';
import { verifiedFindingsCount } from './verified-findings-store.js';
import { storeWorkerFindings } from './worker-findings-store.js';
import { getAgentRuns } from './agent-runs.js';
import { effectiveWorkerTimeoutMs } from './spawn-deadline.js';
import type { PeerSpawnedTab } from './tab-types.js';
import type { SendResult } from './types.js';
import type { NormalizedWorker, SpawnWorkerSpec } from './spawn-types.js';
import type { ParallelWorkerContext, WorkerSession } from './spawn-parallel-setup.js';

/** The claim-check ref of the worker brief (persisted in the KB + on disk). */
async function claimWorkerBrief(
  ctx: ParallelWorkerContext,
  w: NormalizedWorker,
  worker: SpawnWorkerSpec,
  spawned: PeerSpawnedTab,
  session: WorkerSession,
  brief: string,
) {
  return claimWorkerTask({
    parentTabId: ctx.callerTabId,
    workerTabId: spawned.tabId,
    runId: session.runId,
    role: w.role,
    scope: w.title,
    round: worker.round ?? 1,
    workspaceRoot: ctx.workspaceRoot,
    brief,
  });
}

/** Dispatch the task to the child tab (a BOUNDED blocking wait). */
export async function dispatchWorkerTask(
  ctx: ParallelWorkerContext,
  w: NormalizedWorker,
  worker: SpawnWorkerSpec,
  spawned: PeerSpawnedTab,
  session: WorkerSession,
): Promise<SendResult> {
  // SA4E-445 fix #9: the wait is capped by the delegation deadline — a round
  // may never wait longer than the whole delegation budget.
  const effectiveTimeout = effectiveWorkerTimeoutMs(w.timeoutMs, ctx.deadlineAt);
  const brief = w.task ? await generateSubagentBrief(ctx.llm, { role: w.role, task: w.task }) : w.task;
  // SA4E-445 Z5: the brief is persisted (KB + disk) and only the POINTER
  // travels through the bus — the child's user #1 is hydrated by the host.
  const ref = await claimWorkerBrief(ctx, w, worker, spawned, session, brief);
  // SA4E-445 AA2: the FULL brief never travels through the bus — the wire
  // message is the claim-check POINTER (~110 chars, can never blow PEER_010).
  const wireMsg = buildWireTaskPointer({ role: w.role, scope: w.title, round: worker.round ?? 1 }, ref);
  return await ctx.bus.send(
    ctx.callerTabId, spawned.tabId, wireMsg, 'blocking', 'agent', ctx.images, undefined, effectiveTimeout,
    {
      taskKbId: ref.taskKbId,
      ...(ref.localTaskPath ? { localTaskPath: ref.localTaskPath } : {}),
      uiPreview: brief,
    },
  );
}

/** The findings-index row of ONE worker reply. */
async function storeWorkerReply(
  ctx: ParallelWorkerContext,
  worker: SpawnWorkerSpec,
  w: NormalizedWorker,
  sendResult: SendResult,
  session: WorkerSession,
) {
  const tabId = session.spawned?.tabId ?? 'unknown';
  const run = getAgentRuns().get(session.runId);
  // SA4E-445 Z5: the index row carries the claim-check pointers + the Z3
  // counter, and the envelope is emitted for the UI hydration plane.
  return await storeWorkerFindings(ctx.callerTabId, ctx.workspaceRoot, {
    round: worker.round,
    isVerifier: worker.isVerifier === true,
    taskKbId: run?.taskKbId ?? null,
    verifiedCount: verifiedFindingsCount(ctx.callerTabId, ctx.workspaceRoot, tabId),
  }, w.role, w.title, sendResult.reply ?? '', tabId);
}

/** Store the worker's reply in the KB (the parent's findings index). */
export async function storeReply(
  ctx: ParallelWorkerContext,
  worker: SpawnWorkerSpec,
  w: NormalizedWorker,
  sendResult: SendResult,
  session: WorkerSession,
  taskId: string,
): Promise<void> {
  if (!sendResult.reply || sendResult.error) return;
  const tabId = session.spawned?.tabId ?? 'unknown';
  const entry = await storeWorkerReply(ctx, worker, w, sendResult, session);
  await emitReplyEnvelope({
    bus: ctx.bus, parentTabId: ctx.callerTabId, workerTabId: tabId,
    taskId, runId: session.runId, status: 'completed', entry,
    workspaceRoot: ctx.workspaceRoot, text: sendResult.reply,
  });
}
