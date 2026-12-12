/**
 * SA4E-445 — the ASYNC spawn path (fire-and-forget workers).
 *
 * Extracted from tab-tools.ts (fix #7) so the oversized WIP file keeps only
 * the blocking path. The logic is UNCHANGED except for the fix #7 additions:
 * the exclusive scope ownership, the queryable agent run and the SKIPPED
 * reporting (a refused worker is NOT a failure).
 */
import { getCurrentTurnImages } from './runtime.js';
import { textResult } from './tool-results.js';
import { type BriefLlm } from './subagent-prompt.js';
import { atMaxDepth, depthLimitResult, resolveSpawnWorkspaceRoot } from './spawn-guard.js';
import { spawnAsyncWorkers, workerModelResolver } from './spawn-async-worker.js';
import { finalizeAsyncWorkers } from './spawn-async-finalize.js';
import { runSequentialAsync } from './spawn-async-sequential.js';
import { registerChildren } from './worker-children.js';
import type { AsyncSpawnOutcome, AsyncWorkerSpec } from './spawn-async-types.js';
import type { PeerBus } from './bus.js';
import type { PeerTabManager } from './tab-types.js';

/** The resolved context of the async spawn. */
interface AsyncContext {
  workspaceRoot: string;
  callerFallback?: string;
  images: import('../session-host/types.js').TurnImage[] | undefined;
}

/** The guard verdict of the async spawn. */
type AsyncContextResult = { ok: true; ctx: AsyncContext } | { ok: false; result: unknown };

/** Resolve the context of the async spawn (fail-fast when the root is unknown). */
function resolveAsyncContext(bus: PeerBus, callerTabId: string): AsyncContextResult {
  const guard = resolveSpawnWorkspaceRoot(bus, callerTabId);
  if (!guard.ok) return { ok: false, result: textResult({ error: guard.error }) };
  const callerEntry = bus.deps.registry.getEntry(callerTabId);
  return {
    ok: true,
    ctx: {
      workspaceRoot: guard.workspaceRoot,
      callerFallback: callerEntry?.configuredModelId ?? callerEntry?.model,
      images: getCurrentTurnImages(callerTabId),
    },
  };
}

/** Start the SEQUENTIAL branch (the workers run one after the other in the background). */
function startSequential(
  callerTabId: string,
  bus: PeerBus,
  outcome: AsyncSpawnOutcome,
  tabManager: PeerTabManager | undefined,
  workspaceRoot: string,
  images: import('../session-host/types.js').TurnImage[] | undefined,
  startedAt: number,
): unknown {
  // P3 sequential: run in the background so the parent is NOT blocked.
  void runSequentialAsync(callerTabId, bus, outcome.pendingSends, tabManager, workspaceRoot, images, startedAt);
  return textResult({
    status: 'spawned',
    mode: 'sequential',
    workers: outcome.pendingSends.map((s) => ({ workerId: s.tabId, role: s.role, title: s.title })),
    skipped: outcome.skipped,
    note: 'Workers run ONE AT A TIME in order (P3 sequential); ONE consolidated summary arrives when all finish.',
  });
}

/** Start the PARALLEL branch (the parent waits for the children and gets ONE summary). */
function startParallel(
  callerTabId: string,
  bus: PeerBus,
  outcome: AsyncSpawnOutcome,
  tabManager: PeerTabManager | undefined,
  workspaceRoot: string,
  startedAt: number,
): void {
  // SA4E-445: W is now a coordinator — register the children so W waits for
  // them (awaitingChildren) instead of settling before they finish.
  if (outcome.tasks.length > 0) {
    const originalTaskId = bus.deps.tasks.runningTaskFor(callerTabId);
    registerChildren(callerTabId, originalTaskId, outcome.tasks.map((t) => t.taskId));
  }
  // Background: wait for all workers, merge evidence, send ONE summary to the parent, close workers.
  void finalizeAsyncWorkers(callerTabId, bus, outcome.tasks, tabManager, workspaceRoot, outcome.skipped, startedAt);
}

/** The result of the PARALLEL branch (the task ids are returned immediately). */
function parallelResult(outcome: AsyncSpawnOutcome): unknown {
  return textResult({
    status: 'spawned',
    workers: outcome.tasks.map((t) => ({ workerId: t.workerId, role: t.role, title: t.title, taskId: t.taskId })),
    skipped: outcome.skipped,
  });
}

/** SA4E-445 — async parallel spawn: return task IDs immediately, then when ALL
 *  workers finish, merge evidence and send ONE summary to the parent tab. */
export async function executeSpawnParallelAsync(
  callerTabId: string, bus: PeerBus, workers: AsyncWorkerSpec[],
  tabManager?: PeerTabManager, llm?: BriefLlm, sequential = false, toolCallId?: string,
): Promise<unknown> {
  if (atMaxDepth(bus, callerTabId)) return depthLimitResult();
  const resolved = resolveAsyncContext(bus, callerTabId);
  if (!resolved.ok) return resolved.result;
  const { workspaceRoot, callerFallback, images } = resolved.ctx;
  // SA4E-445 fix #7: the wall-clock budget of this delegation starts HERE.
  const startedAt = Date.now();
  const outcome = await spawnAsyncWorkers(
    workers, bus,
    { callerTabId, workspaceRoot, model: workerModelResolver(workspaceRoot, callerFallback), toolCallId },
    tabManager, llm, images, sequential,
  );
  if (sequential) return startSequential(callerTabId, bus, outcome, tabManager, workspaceRoot, images, startedAt);
  startParallel(callerTabId, bus, outcome, tabManager, workspaceRoot, startedAt);
  return parallelResult(outcome);
}
