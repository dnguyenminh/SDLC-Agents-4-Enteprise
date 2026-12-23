/**
 * SA4E-445 FIX (UAT 2026-11-30) + PHẦN 9 (CC4) — the COMPACTION CONTEXT helpers.
 *
 * Context types and helper functions for compaction.
 */
import type {
  WorkerLoopSessionContext,
  WorkerLoopState,
} from './worker-work-loop-types.js';

/** The session context of a worker that CAN compact (the ledger needs both ids). */
export type CompactionContext = WorkerLoopSessionContext & { sessionId: string; workspaceRoot: string };

/** The narrow context of a worker that can compact (undefined when it cannot). */
export function compactionContext(sessionCtx?: WorkerLoopSessionContext): CompactionContext | undefined {
  if (!sessionCtx?.sessionId || !sessionCtx.workspaceRoot) return undefined;
  return sessionCtx as CompactionContext;
}

/** The number of headroom trips the loop has observed. */
export function tripsOf(state: WorkerLoopState): number {
  if (typeof state.headroomTrips === 'number') {
    return Math.max(state.headroomTrips, needsCompactionForTurn(state) ? 1 : 0);
  }
  return needsCompactionForTurn(state) ? 1 : 0;
}

// Re-export from trip module
import { needsCompactionForTurn } from './worker-compaction-trip.js';