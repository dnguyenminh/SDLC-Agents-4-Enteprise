/**
 * SA4E-445 — the BLOCKING parallel spawn path (`peer_spawn_parallel`).
 *
 * Moved out of tab-tools.ts so every file stays inside the 200-line budget
 * (the repo standard: ≤200 lines/file, ≤20 lines/function).
 *
 * SA4E-445 vòng 2 (BUG 2): the blocking branch HONOURS `joinStrategy` (the
 * default is 'allSettled') — `joinAllResult` runs ONLY for the 'all' strategy.
 *
 * The validation ORDER is part of the contract:
 * empty workers (PEER_010) → review-worker leaf (PEER_011) → depth →
 * per-worker validation (PEER_010) → async branch → workspace-root guard →
 * the bounded blocking run.
 */
import { pLimit } from '../../pi-agent/map-reduce/p-limit.js';
import { getCurrentTurnImages } from './runtime.js';
import { executeSpawnParallelAsync } from './spawn-async.js';
import {
  atMaxDepth, depthLimitResult, resolveSpawnWorkspaceRoot, reviewWorkerSpawnRefusal,
} from './spawn-guard.js';
import { resolveConcurrencyLimit } from './spawn-concurrency.js';
import { runParallelWorker } from './spawn-parallel-worker.js';
import { joinResults, resolveJoinStrategy, type JoinStrategy } from './spawn-parallel-join.js';
import type { BlockingSpawnOptions, ParallelWorkerContext } from './spawn-parallel-setup.js';
import { textResult } from './tool-results.js';
import { SpawnParallelParams } from './spawn-params.js';
import type { PeerBus } from './bus.js';
import type { PeerToolDefinition } from './tools.js';
import type { PeerTabManager } from './tab-types.js';
import type { ParallelWorkerResult } from './types.js';
import type { BriefLlm } from './subagent-prompt.js';
import type { SpawnWorkerSpec } from './spawn-types.js';

/** The raw parameters of `peer_spawn_parallel`. */
interface ParallelSpawnParams {
  workers?: SpawnWorkerSpec[];
  joinStrategy?: 'allSettled' | 'all';
  sequential?: boolean;
  async?: boolean;
  collectLate?: boolean;
}

/** The pre-flight verdict of a parallel spawn. */
type ParallelPreflight =
  | { ok: true; workers: SpawnWorkerSpec[]; params: ParallelSpawnParams }
  | { ok: false; result: unknown };

/** Validate the worker list of a parallel spawn (PEER_010 before any branch). */
function validateWorkers(
  workers: unknown,
): { ok: true; workers: SpawnWorkerSpec[] } | { ok: false; message: string } {
  if (!Array.isArray(workers) || workers.length === 0) {
    return { ok: false, message: 'peer_spawn_parallel requires a non-empty workers array.' };
  }
  for (let i = 0; i < workers.length; i++) {
    const w = workers[i] as SpawnWorkerSpec | undefined;
    if (typeof w?.role !== 'string' || w.role.trim().length === 0 || typeof w?.task !== 'string' || w.task.trim().length === 0) {
      return { ok: false, message: `Worker at index ${i} requires non-empty role and task.` };
    }
  }
  return { ok: true, workers: workers as SpawnWorkerSpec[] };
}

/** The pre-flight of a parallel spawn (the validation ORDER is the contract). */
function preflightParallel(
  callerTabId: string,
  bus: PeerBus,
  p: ParallelSpawnParams,
): ParallelPreflight {
  if (!Array.isArray(p.workers) || p.workers.length === 0) {
    return { ok: false, result: textResult({ error: { code: 'PEER_010', message: 'peer_spawn_parallel requires a non-empty workers array.' } }) };
  }
  const leafRefusal = reviewWorkerSpawnRefusal(bus, callerTabId);
  if (leafRefusal) return { ok: false, result: textResult({ error: { code: 'PEER_011', message: leafRefusal } }) };
  if (atMaxDepth(bus, callerTabId)) return { ok: false, result: depthLimitResult() };
  const validated = validateWorkers(p.workers);
  if (!validated.ok) return { ok: false, result: textResult({ error: { code: 'PEER_010', message: validated.message } }) };
  return { ok: true, workers: validated.workers, params: p };
}

/** Build the context ONE parallel worker runs in. */
function buildContext(
  callerTabId: string,
  bus: PeerBus,
  workspaceRoot: string,
  opts: BlockingSpawnOptions,
): ParallelWorkerContext {
  const callerEntry = bus.deps.registry.getEntry(callerTabId);
  return {
    bus, callerTabId, workspaceRoot,
    callerFallback: callerEntry?.configuredModelId ?? callerEntry?.model,
    images: getCurrentTurnImages(callerTabId),
    llm: opts.llm, tabManager: opts.tabManager, collectLate: opts.collectLate,
    deadlineAt: opts.deadlineAt, toolCallId: opts.toolCallId,
  };
}

/** Map one settled promise to a worker result. */
function mapSettled(
  settled: PromiseSettledResult<ParallelWorkerResult>,
  worker: SpawnWorkerSpec,
): ParallelWorkerResult {
  if (settled.status === 'fulfilled') return settled.value;
  return {
    workerId: 'unknown', role: worker.role ?? '', title: worker.title,
    status: 'rejected', output: '',
    error: settled.reason instanceof Error ? settled.reason.message : String(settled.reason),
    evidenceIds: [],
  };
}

/** Run the workers of a parallel spawn with a bounded parallelism. */
async function runBlockingWorkers(
  ctx: ParallelWorkerContext,
  workers: SpawnWorkerSpec[],
  concurrency: number,
): Promise<ParallelWorkerResult[]> {
  const limit = pLimit(concurrency);
  const promises = workers.map((worker) => limit(async () => runParallelWorker(ctx, worker)));
  const settled = await Promise.allSettled(promises);
  return settled.map((s, idx) => mapSettled(s, workers[idx]!));
}

/** The BLOCKING branch of a parallel spawn (the bounded parallel run). */
async function runBlockingSpawn(
  callerTabId: string,
  bus: PeerBus,
  workers: SpawnWorkerSpec[],
  joinStrategy: JoinStrategy,
  opts: BlockingSpawnOptions,
): Promise<unknown> {
  const guard = resolveSpawnWorkspaceRoot(bus, callerTabId);
  if (!guard.ok) return textResult({ error: guard.error });
  const ctx = buildContext(callerTabId, bus, guard.workspaceRoot, opts);
  const concurrency = opts.sequential ? 1 : resolveConcurrencyLimit(bus, callerTabId);
  const results = await runBlockingWorkers(ctx, workers, concurrency);
  return joinResults(joinStrategy, results);
}

/** `peer_spawn_parallel` — spawn N workers with a bounded parallelism. */
export async function executeSpawnParallel(
  callerTabId: string,
  bus: PeerBus,
  params: unknown,
  tabManager?: PeerTabManager,
  llm?: BriefLlm,
  options?: { deadlineAt?: number; toolCallId?: string },
): Promise<unknown> {
  const p = (params ?? {}) as ParallelSpawnParams;
  const pre = preflightParallel(callerTabId, bus, p);
  if (!pre.ok) return pre.result;
  if (p.async) {
    return executeSpawnParallelAsync(callerTabId, bus, pre.workers, tabManager, llm, p.sequential === true, options?.toolCallId);
  }
  return runBlockingSpawn(callerTabId, bus, pre.workers, resolveJoinStrategy(p.joinStrategy), {
    tabManager, llm, collectLate: p.collectLate !== false,
    sequential: p.sequential === true, deadlineAt: options?.deadlineAt,
    toolCallId: options?.toolCallId,
  });
}

/** The prompt guidelines of `peer_spawn_parallel`. */
const SPAWN_PARALLEL_GUIDELINES = [
  'Use peer_spawn_parallel for embarrassingly parallel tasks across specialized agents.',
  'Workers open as visible tabs by default (the user can inspect them); pass headless:true to run hidden.',
  'CHOOSE THE STRATEGY (like a manager allocating work):',
  '  • async:false (blocking) — when you NEED the results to continue your own next step (the sub-task is a prerequisite for your deliverable). You wait and get outputs inline.',
  '  • async:true (parallel) — when you can do OTHER work while they run (independent tasks). You continue immediately; ONE consolidated summary arrives as a message when they finish.',
  'When unsure, prefer async:false for a single deliverable (you need the findings), async:true for genuinely independent background work.',
];

/** The `peer_spawn_parallel` tool definition. */
export function buildPeerSpawnParallelTool(
  callerTabId: string,
  bus: PeerBus,
  tabManager?: PeerTabManager,
  llm?: BriefLlm,
): PeerToolDefinition {
  return {
    name: 'peer_spawn_parallel',
    label: 'Peer spawn parallel',
    description: 'Spawn multiple worker agents concurrently with bounded parallelism, timeout resilience, and per-worker cleanup. Workers open as VISIBLE tabs (pass headless:true to hide). Set async:true to return task IDs immediately — when all workers finish, ONE summary is sent back to you automatically.',
    parameters: SpawnParallelParams,
    promptSnippet: 'Spawn parallel workers to execute sub-tasks concurrently',
    promptGuidelines: SPAWN_PARALLEL_GUIDELINES,
    execute: async (id: string, params: unknown) => executeSpawnParallel(callerTabId, bus, params, tabManager, llm, { toolCallId: id }),
  };
}
