/**
 * SA4E-445 FIX (UAT 2026-11-30) + PHẦN 9 (CC4) — the COMPACTION PUBLICATION logic.
 *
 * Publish the compaction block of the CURRENT trip (ONCE per trip).
 * Inject the compaction digest into the next prompt (+ publish the block).
 */
import type { ToolLiveEvent } from '../pi-event-mapper.js';
import { offloadThinkingToTempKb } from './worker-context-compaction-block.js';
import { compactionContext, tripsOf } from './worker-context-compaction-context.js';
import { digestOf } from './worker-context-compaction-digest.js';
import { countersOf, writeTripMetrics } from './worker-context-compaction-metrics.js';
import { cachedDigest } from './worker-compaction-digest.js';
import { compactionReason, needsCompactionForTurn } from './worker-compaction-trip.js';
import type { CompactionContext, WorkerLoopState, WorkerLoopSessionContext } from './worker-work-loop-types.js';

/**
 * Publish the compaction block of the CURRENT trip (ONCE per trip).
 *
 * SA4E-445 FIX: the publication is bound to the TRIP, not to the prompt build —
 * a trip in the final turn (no next prompt) still gets its block.
 *
 * SA4E-445 Vòng 6.2 (HM1): the block is published for a CUT turn too.
 */
export async function publishTripCompaction(
  state: WorkerLoopState, sessionCtx: WorkerLoopSessionContext | undefined,
  onToolEvent?: (e: ToolLiveEvent) => void, isSynthesis?: boolean,
): Promise<string> {
  const ctx = compactionContext(sessionCtx);
  if (!ctx) return '';
  // SA4E-454 dot 8.5 Muc 1: the 80% high-water — below it the cut turn is the
  // thinking-cap continue path's business (Muc 3), never a compaction trip.
  if (!needsCompactionForTurn(state, { usedTokens: state.result.usedTokens ?? state.usedTokens, nCtx: ctx.nCtx })) return '';
  const trips = tripsOf(state);
  if ((state.compactedTrip ?? 0) >= trips) return '';
  const before = countersOf(state);
  const block = await digestOf(state, ctx, isSynthesis);
  state.compactionCount = (state.compactionCount ?? 0) + 1;
  state.compactedTrip = trips;
  const summary = cachedDigest(state, trips);
  offloadThinkingToTempKb(ctx.sessionId, ctx.workspaceRoot, state.lastThinking ?? '', summary?.decisions[0]);
  const id = `compaction-${state.compactionCount}`;
  try {
    onToolEvent?.({ phase: 'start', id, name: 'context-compaction', args: { reason: compactionReason(state) } });
    onToolEvent?.({ phase: 'end', id, name: 'context-compaction', result: block });
  } catch { /* the UI event must never break the worker */ }
  writeTripMetrics(state, ctx, before);
  return block;
}

/**
 * Inject the compaction digest into the next prompt (+ publish the block).
 *
 * The digest is injected EVERY time (the next prompt must carry it); the
 * BLOCK is published only once per trip.
 *
 * SA4E-445 Vòng 6.2 (HM1): the guard accepts a CUT turn with thinking too —
 * the forced report turn MUST carry the digest of the thinking that the
 * eviction is about to destroy.
 */
export async function maybeCompactForHeadroom(
  state: WorkerLoopState, prompt: string, sessionCtx: WorkerLoopSessionContext | undefined,
  onToolEvent?: (e: ToolLiveEvent) => void, isSynthesis?: boolean,
): Promise<string> {
  const ctx = compactionContext(sessionCtx);
  if (!ctx) return prompt;
  if (!needsCompactionForTurn(state, { usedTokens: state.result.usedTokens ?? state.usedTokens, nCtx: ctx.nCtx })) return prompt;
  await publishTripCompaction(state, ctx, onToolEvent, isSynthesis);
  return `${prompt}\n\n${await digestOf(state, ctx, isSynthesis)}`;
}