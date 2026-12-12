/**
 * SA4E-445 — the shared types of the ASYNC spawn path.
 *
 * Extracted from spawn-async.ts (fix #7) so the spawn module, the worker
 * module and the finalizer module can share them without a circular import.
 */
import type { SpawnWorkerSpec } from './spawn-types.js';

/** SA4E-445 async parallel — one spawned worker + its async task id. */
export interface AsyncWorkerTask {
  workerId: string;
  role: string;
  title: string;
  taskId: string;
  timeoutMs?: number;
  /** SA4E-445 v2.6: delegation round + verifier flag, stored with the findings. */
  round?: number;
  isVerifier?: boolean;
  /** SA4E-445 fix #7: the agent-run registry id (queryable through peer_agents). */
  runId?: string;
}

/** SA4E-445 fix #7: a worker that was NOT spawned (its scope is owned elsewhere). */
export interface SkippedAsyncWorker {
  role: string;
  title: string;
  reason: string;
}

/** A worker whose brief is ready but NOT dispatched yet (the sequential mode). */
export interface PendingAsyncSend {
  tabId: string;
  brief: string;
  timeoutMs?: number;
  role: string;
  title: string;
  round?: number;
  isVerifier?: boolean;
  runId?: string;
  /** SA4E-445 Z5: the claim-check pointer of the persisted brief. */
  taskKbId?: number | null;
  /** SA4E-445 Z5: the local copy of the persisted brief. */
  localTaskPath?: string;
  /** SA4E-445 AA2: the claim-check POINTER that travels through the bus. */
  wireMessage?: string;
}

/** The worker parameters of the ASYNC spawn path (= the shared spawn spec). */
export type AsyncWorkerSpec = SpawnWorkerSpec;

/** SA4E-445: the context of ONE async worker (the caller + the resolved model). */
export interface AsyncWorkerContext {
  callerTabId: string;
  workspaceRoot: string;
  model: string;
  /** SA4E-445: the spawn tool-call id (the anchor of the activity block). */
  toolCallId?: string;
}

/** SA4E-445: the context of the async spawn loop (the model resolves per worker). */
export interface AsyncSpawnContext {
  callerTabId: string;
  workspaceRoot: string;
  model: (w: AsyncWorkerSpec) => string;
  /** SA4E-445: the spawn tool-call id (the anchor of the activity block). */
  toolCallId?: string;
}

/** The outcome of the async spawn loop. */
export interface AsyncSpawnOutcome {
  tasks: AsyncWorkerTask[];
  skipped: SkippedAsyncWorker[];
  pendingSends: PendingAsyncSend[];
  spawnedIds: string[];
}
