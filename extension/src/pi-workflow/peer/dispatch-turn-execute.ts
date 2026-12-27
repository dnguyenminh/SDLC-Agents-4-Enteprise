/**
 * SA4E-445 — the MODEL CALL of one peer turn: the promptTurn call, the bounded
 * worker work loop for auto-spawned workers and the idle watchdog around both.
 * (Split out of dispatch.ts — one concern per file, ≤20 lines per function.)
 */
import { runWorkerWorkLoop } from './worker-work-loop.js';
import { withWorkerWatchdog } from './worker-watchdog.js';
import { isPeerTurnStopped, peerTurnEpoch } from './peer-stop.js';
import { createThinkingAccumulator, exploreThinkingSink } from './worker-thinking-fallback.js';
import { toolEventWithStepReset, type WorkerThinkingSink } from './worker-thinking-step-reset.js';
import { proportionalThinkingCapChars, usableFromNCtx } from '../../pi-agent/proportional-budget.js';
import { emitPeerContext } from './peer-context-event.js';
import { getAgentRuns } from './agent-runs.js';
import type { TurnContext, TurnResult } from './dispatch-turn-types.js';
import type { WorkerLoopSessionContext } from './worker-work-loop-types.js';

/**
 * SA4E-445 A2: the watchdog guards a WORKER turn only. A coordinator tab that
 * receives an inbound peer task (the late-worker notice, a reverse request)
 * was wrapped too - the watchdog then aborted the COORDINATOR itself after
 * the worker budget expired (UAT 2026-11-28).
 */
export async function runTurnWithWatchdog(ctx: TurnContext): Promise<TurnResult> {
  if (!ctx.peer.spawnedByPeer) return runTurnBody(ctx);
  return withWorkerWatchdog(runTurnBody(ctx), ctx.peer, ctx.activity);
}

/** The prompt options of one peer turn (images + optional verify mode). */
function peerTurnOptions(ctx: TurnContext): Record<string, unknown> {
  return {
    turnOrigin: 'peer',
    ...(ctx.task.images && ctx.task.images.length > 0 ? { images: ctx.task.images } : {}),
    ...(ctx.ebvVerify ? { ebvMode: 'verify' as const } : {}),
  };
}

/**
 * Capture the FIRST turn's substantive thinking (fallback report for W1).
 *
 * SA4E-445 FIX: `onThinking` receives STREAMING DELTAS (1–15 chars), so the
 * old per-delta `length >= MIN_THINKING_CHARS` check NEVER fired — the worker
 * lost its whole analysis and the compaction offload had nothing to write.
 * The shared accumulator concatenates the deltas and keeps the running buffer.
 *
 * SA4E-445 JJ12: `maxChars` caps the stored thinking of a small-tier
 * exploration turn (nCtx <= 16384) at 8,000 chars so the model does not burn
 * its whole output budget on internal monologue.
 */
function thinkingCapture(onThinking?: (t: string) => void, maxChars?: number): { fn?: (t: string) => void; get: () => string | undefined } {
  const holder: { lastThinking?: string } = {};
  if (!onThinking) return { fn: undefined, get: () => undefined };
  const acc = createThinkingAccumulator(holder, onThinking);
  const fn = maxChars
    ? (delta: string) => {
        acc.onThinking(delta);
        if (holder.lastThinking && holder.lastThinking.length > maxChars) {
          holder.lastThinking = holder.lastThinking.slice(0, maxChars);
        }
      }
    : acc.onThinking;
  return { fn, get: () => holder.lastThinking };
}

/** SA4E-445 BB1: the narrow scope of the worker (its own run in the registry). */
function workerScopeOf(ctx: TurnContext): string | undefined {
  const parentTabId = ctx.peer.parentTabId;
  if (!parentTabId) return undefined;
  const run = getAgentRuns().list({ parentTabId }).find((r) => r.tabId === ctx.peer.tabId);
  return run?.scope;
}

/** The gauge + stop-flag hooks of the worker loop session context. */
function workerLoopHooks(ctx: TurnContext, epoch: number): Pick<WorkerLoopSessionContext, 'onContext' | 'shouldStop'> {
  const { peer } = ctx;
  // `epoch` was read when THIS turn began: a newer turn on the tab stops this loop (peer-stop.ts).
  return {
    // SA4E-445 FIX: the worker tab's context gauge (it stayed at 0).
    onContext: (usedTokens: number) => emitPeerContext(ctx.bus, peer, usedTokens),
    shouldStop: () => isPeerTurnStopped(peer.tabId, epoch),
  };
}

/** The worker-loop session context of ONE worker turn. */
function workerContextOf(ctx: TurnContext, epoch: number, initialThinking?: string): WorkerLoopSessionContext {
  const { peer } = ctx;
  const scope = workerScopeOf(ctx);
  return {
    sessionId: peer.tabId,
    workspaceRoot: peer.workspaceRoot,
    // SA4E-445 PHẦN 9 (CC4): the fail-open LLM of the compaction digest.
    ...(ctx.host.compactLlm ? { llm: ctx.host.compactLlm } : {}),
    task: ctx.taskText,
    role: peer.role,
    // SA4E-445 BB1: the narrow scope of the worker (the forced report cites it).
    ...(scope ? { scope } : {}),
    // SA4E-445 FIX: the verified findings live under the coordinator tab id.
    ...(peer.parentTabId ? { parentTabId: peer.parentTabId } : {}),
    ...(peer.nCtxDetected ? { nCtx: peer.nCtxDetected } : {}),
    // SA4E-454 m3 Bug #4: verifiers get the tighter exploration budget.
    ...(peer.isVerifier === true ? { isVerifier: true } : {}),
    ...(initialThinking ? { initialThinking } : {}),
    ...workerLoopHooks(ctx, epoch),
  };
}

/**
 * The FIRST turn's exploration sink + tool events (dot 8.5 Muc 3: the sink is
 * PER-STEP — every tool-call boundary resets the counter; the accumulated
 * 184 + 7.009 + 2.939 = 10.132c used to cut 9/11 workers at 35–58% context).
 */
function explorationOf(
  ctx: TurnContext, cap: { fn?: (t: string) => void; get: () => string | undefined },
  onToolEvent?: (e: never) => void,
): { sink?: WorkerThinkingSink; toolEvents?: (e: never) => void } {
  const { peer, host } = ctx;
  if (!peer.spawnedByPeer) return { sink: cap.fn as WorkerThinkingSink | undefined, toolEvents: onToolEvent };
  const sink = exploreThinkingSink(
    () => host.abort?.(), cap.fn, peer.nCtxDetected, undefined, peer.isVerifier === true,
  ) as WorkerThinkingSink | undefined;
  return { sink: (sink ?? cap.fn) as WorkerThinkingSink | undefined, toolEvents: toolEventWithStepReset(sink, onToolEvent) };
}

/**
 * The turn body: the model call, then the bounded worker work loop.
 *
 * Exported for the SA4E-445 JJ12 AC#3 tests (the first turn's thinking-cap
 * stop must be asserted at the REAL entry point, not through a re-implementation).
 */
export async function runTurnBody(ctx: TurnContext): Promise<TurnResult> {
  const { peer, host, onToolEvent, onThinking, wrapped } = ctx;
  const epoch = peerTurnEpoch(peer.tabId); // captured BEFORE the first model call
  // SA4E-454 dot 8.4: the exploration cap is PROPORTIONAL at EVERY window.
  const nCtx = typeof peer.nCtxDetected === 'number' && peer.nCtxDetected > 0 ? peer.nCtxDetected : undefined;
  const thinkCap = nCtx !== undefined
    ? proportionalThinkingCapChars(usableFromNCtx(nCtx), undefined, peer.isVerifier === true)
    : undefined;
  const cap = thinkingCapture(onThinking, thinkCap);
  const exploration = explorationOf(ctx, cap, onToolEvent);
  const first = await host.promptTurn(wrapped, peerTurnOptions(ctx), exploration.toolEvents as never, exploration.sink);
  if (!peer.spawnedByPeer) return first;
  const opts = peerTurnOptions(ctx) as { turnOrigin: 'peer' };
  return await runWorkerWorkLoop(host, first, opts, onToolEvent, onThinking, workerContextOf(ctx, epoch, cap.get()));
}