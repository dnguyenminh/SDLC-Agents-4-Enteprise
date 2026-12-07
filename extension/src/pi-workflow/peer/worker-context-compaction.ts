/**
 * SA4E-445 FIX (UAT 2026-11-30) + PHẦN 9 (CC4) — the COMPACTION TRIP publisher.
 *
 * THE LIVE DEFECT (tab `e42bc83f-9160`, "verify backend src"): the neutral
 * `✓ context-checkpoint` block is published by the guard at TRIP time, but the
 * `context-compaction` block used to be published by the worker work loop at
 * the NEXT PROMPT BUILD (`maybeCompactForHeadroom`). When the 70% brake
 * tripped in the LAST turn (the synthesis turn) there was no next prompt to
 * build — so the user saw a checkpoint with NOTHING after it.
 *
 * THE CONTRACT:
 *   - the compaction block is a CONSEQUENCE of a headroom trip: it is published
 *     the moment the loop OBSERVES the trip (ONE block per trip), never "at
 *     the next prompt";
 *   - the prompt injection stays a SEPARATE concern (the digest must reach
 *     the next prompt even when the block was already published);
 *   - the trip metadata must survive an EMPTY turn (a brake often produces no
 *     output at all — dropping it hid the trip from the publisher).
 *
 * SA4E-445 PHẦN 9 (CC4) — THE DIGEST IS LLM-BASED (RUN-LOG #43/#44):
 *   The digest of a trip is computed ONCE (an LLM call, then the heuristic
 *   fail-open) and cached on the state, so the published block and the prompt
 *   injection carry the SAME digest and the worker pays for ONE call.
 *
 * (The block BUILDER lives in worker-context-compaction-block.ts.)
 */
import type { ToolLiveEvent } from '../pi-event-mapper.js';
import { isHeadroomStop } from './worker-work-loop-policy.js';
import { buildWorkerCompactionBlock, offloadThinkingToTempKb } from './worker-context-compaction-block.js';
import { filesRead } from './worker-compaction-block-sections.js';
import { buildCompactionDigest, cacheDigest, cachedDigest } from './worker-compaction-digest.js';
import type {
  WorkerLoopSessionContext,
  WorkerLoopState,
  WorkerTurnResult,
} from './worker-work-loop-types.js';

export {
  MAX_COMPACTION_CHARS, buildWorkerCompactionBlock, compactionHeader, offloadThinkingToTempKb,
} from './worker-context-compaction-block.js';

/** The session context of a worker that CAN compact (the ledger needs both ids). */
type CompactionContext = WorkerLoopSessionContext & { sessionId: string; workspaceRoot: string };

/** The narrow context of a worker that can compact (undefined when it cannot). */
function compactionContext(sessionCtx?: WorkerLoopSessionContext): CompactionContext | undefined {
  if (!sessionCtx?.sessionId || !sessionCtx.workspaceRoot) return undefined;
  return sessionCtx as CompactionContext;
}

/** True when the turn was stopped by the 70% token-headroom brake. */
export function isHeadroomTrip(result: WorkerTurnResult | undefined): boolean {
  return isHeadroomStop(result ?? {});
}

/**
 * Count a headroom trip (the compaction block is published ONCE per trip).
 *
 * The counter never falls behind the published blocks: a state built outside
 * the loop (a test double) may already carry a published block.
 */
export function noteHeadroomTrip(state: WorkerLoopState, turn?: WorkerTurnResult): boolean {
  if (!isHeadroomTrip(turn)) return false;
  const trips = (state.headroomTrips ?? 0) + 1;
  state.headroomTrips = Math.max(trips, (state.compactedTrip ?? 0) + 1);
  return true;
}

/** The number of headroom trips the loop has observed. */
function tripsOf(state: WorkerLoopState): number {
  if (typeof state.headroomTrips === 'number') return state.headroomTrips;
  return isHeadroomTrip(state.result) ? 1 : 0;
}

/** The digest of the CURRENT trip (computed once, then cached). */
async function digestFor(
  state: WorkerLoopState, ctx: CompactionContext, trip: number,
): Promise<CompactionSummaryResult> {
  const cached = cachedDigest(state, trip);
  if (cached) return cached;
  // SA4E-445 PHẦN 11 (EE6) — THE DIGEST KNOWS THE FILES:
  //   the prompt used to say `FILES READ: (none)` on EVERY trip (a hard-coded
  //   empty list), so the model summarised a context it could not see.
  const digest = await buildCompactionDigest(ctx.llm, {
    thinking: state.lastThinking, task: ctx.task,
    files: filesRead(ctx.sessionId, ctx.workspaceRoot), toolCalls: state.totalTools,
  });
  cacheDigest(state, trip, digest);
  return digest;
}

/** The shape returned by `digestFor` (the summary model). */
type CompactionSummaryResult = NonNullable<ReturnType<typeof cachedDigest>>;

/** The compaction block of the CURRENT trip. */
async function digestOf(
  state: WorkerLoopState, ctx: CompactionContext, isSynthesis?: boolean,
): Promise<string> {
  const trip = tripsOf(state);
  const summary = await digestFor(state, ctx, trip);
  return buildWorkerCompactionBlock({
    task: ctx.task, role: ctx.role, sessionId: ctx.sessionId, workspaceRoot: ctx.workspaceRoot,
    parentTabId: ctx.parentTabId, resultText: state.result.text ?? '',
    toolCalls: state.totalTools, thinking: state.lastThinking, isSynthesis,
    summary, contextTokens: state.usedTokens, contextWindow: ctx.nCtx,
  });
}

/**
 * Publish the compaction block of the CURRENT trip (ONCE per trip).
 *
 * SA4E-445 FIX: the publication is bound to the TRIP, not to the prompt build —
 * a trip in the final turn (no next prompt) still gets its block.
 */
export async function publishTripCompaction(
  state: WorkerLoopState, sessionCtx: WorkerLoopSessionContext | undefined,
  onToolEvent?: (e: ToolLiveEvent) => void, isSynthesis?: boolean,
): Promise<string> {
  const ctx = compactionContext(sessionCtx);
  if (!ctx || !isHeadroomTrip(state.result)) return '';
  const trips = tripsOf(state);
  if ((state.compactedTrip ?? 0) >= trips) return '';
  const block = await digestOf(state, ctx, isSynthesis);
  state.compactionCount = (state.compactionCount ?? 0) + 1;
  state.compactedTrip = trips;
  const summary = cachedDigest(state, trips);
  offloadThinkingToTempKb(ctx.sessionId, ctx.workspaceRoot, state.lastThinking ?? '', summary?.decisions[0]);
  const id = `compaction-${state.compactionCount}`;
  try {
    onToolEvent?.({ phase: 'start', id, name: 'context-compaction', args: { reason: 'TOKEN_HEADROOM_REACHED' } });
    onToolEvent?.({ phase: 'end', id, name: 'context-compaction', result: block });
  } catch { /* the UI event must never break the worker */ }
  return block;
}

/**
 * Inject the compaction digest into the next prompt (+ publish the block).
 *
 * The digest is injected EVERY time (the next prompt must carry it); the
 * BLOCK is published only once per trip.
 */
export async function maybeCompactForHeadroom(
  state: WorkerLoopState, prompt: string, sessionCtx: WorkerLoopSessionContext | undefined,
  onToolEvent?: (e: ToolLiveEvent) => void, isSynthesis?: boolean,
): Promise<string> {
  const ctx = compactionContext(sessionCtx);
  if (!ctx || !isHeadroomTrip(state.result)) return prompt;
  await publishTripCompaction(state, ctx, onToolEvent, isSynthesis);
  return `${prompt}\n\n${await digestOf(state, ctx, isSynthesis)}`;
}
