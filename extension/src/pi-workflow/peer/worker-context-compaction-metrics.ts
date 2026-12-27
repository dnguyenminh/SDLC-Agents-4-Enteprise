/**
 * SA4E-445 FIX (UAT 2026-11-30) + PHẦN 9 (CC4) — the COMPACTION METRICS helpers.
 *
 * Counters and metrics for compaction trips.
 */
import type { WorkerLoopState } from './worker-work-loop-types.js';
import { writeCompactionMetrics, type CompactionMetrics } from './worker-compaction-metrics.js';
import type { CompactionContext } from './worker-context-compaction-context.js';
import { tripsOf } from './worker-context-compaction-context.js';

/**
 * SA4E-445 Vòng 6.2 (bổ sung) — the counters of the compaction as they are.
 *
 * They live on the worker-loop state (a RAM object) ⇒ the live run could not
 * measure them. This snapshot is the BASE of the delta the disk artifact gets.
 */
type Counters = Required<CompactionMetrics>;

export function countersOf(state: WorkerLoopState): Required<CompactionMetrics> {
  return {
    trips: tripsOf(state),
    compactionLlmCalls: state.compactionLlmCalls ?? 0,
    totalCompactionMs: state.totalCompactionMs ?? 0,
    compactionFoldPasses: state.compactionFoldPasses ?? 0,
    compactionFoldFailed: state.compactionFoldFailed ?? 0,
    digestLlmSucceeded: state.digestLlmSucceeded ?? 0,
    digestFallbackCount: state.digestFallbackCount ?? 0,
  };
}

/** The counters this trip ADDED to the state (the artifact ADDS THEM UP). */
export function deltaOf(before: Counters, after: Counters): CompactionMetrics {
  return {
    trips: after.trips,
    compactionLlmCalls: after.compactionLlmCalls - before.compactionLlmCalls,
    totalCompactionMs: after.totalCompactionMs - before.totalCompactionMs,
    compactionFoldPasses: after.compactionFoldPasses - before.compactionFoldPasses,
    compactionFoldFailed: after.compactionFoldFailed - before.compactionFoldFailed,
    digestLlmSucceeded: after.digestLlmSucceeded - before.digestLlmSucceeded,
    digestFallbackCount: after.digestFallbackCount - before.digestFallbackCount,
  };
}

/** Write the metrics of the trip to the session artifact (fail-open). */
export function writeTripMetrics(
  state: WorkerLoopState, ctx: CompactionContext, before: Counters,
): void {
  writeCompactionMetrics(ctx.sessionId, ctx.workspaceRoot, deltaOf(before, countersOf(state)));
}