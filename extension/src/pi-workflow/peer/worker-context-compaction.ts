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
 * SA4E-445 PHẦN 9 (CC4) — THE DIGEST IS LLM-BASED: computed ONCE per trip
 * (LLM, then the heuristic fail-open) and cached on the state.
 *
 * SA4E-445 fix #8: injects ROLE BOUNDARIES (hard constraints from agent persona
 * digest) into the compaction digest to preserve CANNOT do / MUST / NEVER
 * across compaction cycles.
 *
 * (The block BUILDER lives in worker-context-compaction-block.ts.)
 */
import type { ToolLiveEvent } from '../pi-event-mapper.js';
import { buildWorkerCompactionBlock, offloadThinkingToTempKb } from './worker-context-compaction-block.js';
import { filesRead } from './worker-compaction-block-sections.js';
import { buildCountedDigest, cacheDigest, cachedDigest } from './worker-compaction-digest.js';
import { ledgerErrorLines, ledgerEvidenceGaps } from './worker-compaction-context-errors.js';
import { collectThinkingBlocks } from './worker-compaction-fold-text.js';
import { writeCompactionMetrics, type CompactionMetrics } from './worker-compaction-metrics.js';
import { compactionReason, needsCompactionForTurn } from './worker-compaction-trip.js';
import { getAgentPersonaDigestSync } from './agent-persona-digest.js';
import type {
  WorkerLoopSessionContext,
  WorkerLoopState,
} from './worker-work-loop-types.js';

export {
  MAX_COMPACTION_CHARS, buildWorkerCompactionBlock, compactionHeader, offloadThinkingToTempKb,
} from './worker-context-compaction-block.js';

export {
  compactionReason, isCompactionTripFor, isHeadroomTrip, needsCompactionForTurn, noteHeadroomTrip,
} from './worker-compaction-trip.js';

/** The session context of a worker that CAN compact (the ledger needs both ids). */
type CompactionContext = WorkerLoopSessionContext & { sessionId: string; workspaceRoot: string };

/** The narrow context of a worker that can compact (undefined when it cannot). */
function compactionContext(sessionCtx?: WorkerLoopSessionContext): CompactionContext | undefined {
  if (!sessionCtx?.sessionId || !sessionCtx.workspaceRoot) return undefined;
  return sessionCtx as CompactionContext;
}

/** The number of headroom trips the loop has observed. */
function tripsOf(state: WorkerLoopState): number {
  if (typeof state.headroomTrips === 'number') {
    return Math.max(state.headroomTrips, needsCompactionForTurn(state) ? 1 : 0);
  }
  return needsCompactionForTurn(state) ? 1 : 0;
}

/**
 * The digest of the CURRENT trip (computed once, then cached).
 *
 * SA4E-445 PHẦN 11 (EE6): the prompt knows the files the worker read.
 * SA4E-445 Vòng 6.2 (HM2): the WHOLE thinking history is FOLDED, not cut,
 *   and every LLM call of the compaction is counted on the state.
 * SA4E-445 Vòng 6.2.2 (HM6): the failed tool calls AND the evidence gaps of
 *   the ledger are facts the next turn must not lose ⇒ the prompt carries them.
 *
 * SA4E-445 fix #8: injects ROLE BOUNDARIES (hard constraints from agent persona
 * digest) to preserve CANNOT do / MUST / NEVER across compaction cycles.
 */
async function digestFor(
  state: WorkerLoopState, ctx: CompactionContext, trip: number,
): Promise<CompactionSummaryResult> {
  const cached = cachedDigest(state, trip);
  if (cached) return cached;

  // SA4E-445 fix #8: fetch agent persona digest for the worker's role to get hardConstraints
  let roleBoundaries: readonly string[] = [];
  if (ctx.role && ctx.workspaceRoot) {
    const personaDigest = getAgentPersonaDigestSync(ctx.workspaceRoot, ctx.role);
    if (personaDigest?.hardConstraints?.length) {
      roleBoundaries = personaDigest.hardConstraints;
    }
  }

  const digest = await buildCountedDigest(ctx.llm, {
    thinking: state.lastThinking, task: ctx.task,
    files: filesRead(ctx.sessionId, ctx.workspaceRoot), toolCalls: state.totalTools,
    thinkingBlocks: collectThinkingBlocks(ctx.sessionId, ctx.workspaceRoot),
    nCtx: ctx.nCtx,
    toolErrors: ledgerErrorLines(ctx.sessionId, ctx.workspaceRoot),
    evidenceGaps: ledgerEvidenceGaps(ctx.sessionId, ctx.workspaceRoot),
    roleBoundaries,
  }, state);
  cacheDigest(state, trip, digest);
  return digest;
}

/** The shape returned by `digestFor` (the summary model). */
type CompactionSummaryResult = NonNullable<ReturnType<typeof cachedDigest>>;

/**
 * SA4E-445 Vòng 6.2 (bổ sung) — the counters of the compaction as they are.
 *
 * They live on the worker-loop state (a RAM object) ⇒ the live run could not
 * measure them. This snapshot is the BASE of the delta the disk artifact gets.
 */
type Counters = Required<CompactionMetrics>;

function countersOf(state: WorkerLoopState): Counters {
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
function deltaOf(before: Counters, after: Counters): CompactionMetrics {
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
function writeTripMetrics(
  state: WorkerLoopState, ctx: CompactionContext, before: Counters,
): void {
  writeCompactionMetrics(ctx.sessionId, ctx.workspaceRoot, deltaOf(before, countersOf(state)));
}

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
