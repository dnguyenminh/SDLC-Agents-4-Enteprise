/**
 * SA4E-445 D4 + fix #9 — the watchdog RACE of ONE worker turn.
 *
 *  1. IDLE — after a window of COMPLETE silence (no tool event, no thinking
 *     delta) the host ASKS the LLM server whether the worker is still being
 *     processed (worker-watchdog-idle.ts) and kills it ONLY when it is dead
 *     (user rule 2026-12-24: ask first, then decide). A busy worker is kept.
 *  2. WORK BUDGET — an opt-in wall-clock ceiling (disabled by default; the
 *     worker follows the STOP RULES instead, worker-stop-rules.ts).
 *
 * SA4E-445 A2: the guard is OWNED by its turn (worker-watchdog-slot.ts) and
 * fires ONCE — a stale guard never silences the NEXT turn on the same tab.
 */
import { markPeerStopped } from './peer-stop.js';
import { getAgentRuns } from './agent-runs.js';
import { workerBudgetLimits } from './worker-budget.js';
import { workerWatchdogMs } from './worker-watchdog-limits.js';
import { budgetExceededError, totalBudgetMs } from './worker-watchdog-budget.js';
import { settleAfterCut } from './worker-watchdog-settle.js';
import { claimWatchdogSlot, type WatchdogSlot } from './worker-watchdog-slot.js';
import type { PeerRegistryEntry } from './types.js';
import type { WatchdogActivity } from './worker-watchdog-types.js';
import { checkSilentWorker } from './worker-watchdog-idle.js';
import type { WatchdogGuards } from './worker-watchdog-guards.js';

/** Poll interval — fine enough for short test budgets, cheap for long ones. */
function pollInterval(ms: number): number {
  return Math.max(5, Math.min(1000, Math.floor(ms / 4)));
}

/** Abort the worker's cached session host (best-effort, never throws). */
async function abortWorkerHost(peer: PeerRegistryEntry): Promise<void> {
  try {
    const m = await import('../session-host/registry.js');
    await m.abortSessionHost(peer.workspaceRoot, peer.tabId);
  } catch { /* best-effort — the stop flag is the guarantee */ }
}

/** Stop the polling and release the lease (the guard is done). */
function stopPolling(g: WatchdogGuards): void {
  g.stopTimer?.();
  g.slot?.dispose();
}

/** Stop the worker and reject the turn (the stop flag goes up FIRST). */
function fire(g: WatchdogGuards, err: Error): void {
  // The cut happens ONCE: a second fire would re-abort the host and re-mark
  // a tab that already moved on to another turn.
  if (g.fired) return;
  g.fired = true;
  stopPolling(g);
  // D1: the stop flag goes up FIRST — the abort below may be lost between
  // SDK runs, the flag is checked by our own continuation loop.
  markPeerStopped(g.peer.tabId, 'timeout');
  // SA4E-445 A2: the agent run must be marked DEAD right now — `peer_agents`
  // kept reporting "running / alive=true" for 18 minutes after the worker was
  // already killed, so the coordinator re-spawned the same scope.
  markRunDead(g.peer.tabId, err);
  void abortWorkerHost(g.peer);
  g.cut?.(err);
}

/** Mark the agent run of the cut worker DEAD (never breaks the watchdog). */
function markRunDead(tabId: string, err: Error): void {
  try {
    const run = getAgentRuns().getByTab(tabId);
    if (!run) return;
    getAgentRuns().markDead(run.runId, 'crashed', err.message);
  } catch { /* the watchdog must never break */ }
}

/** The interval body: the work budget first, then the idle watchdog. */
function checkGuards(g: WatchdogGuards): void {
  // A stale guard (a newer turn owns the tab) may NEVER fire.
  if (!g.slot?.isCurrent()) { stopPolling(g); return; }
  const elapsed = Date.now() - g.startedAt;
  if (g.workMs > 0 && elapsed >= totalBudgetMs(g.workMs)) {
    fire(g, budgetExceededError(g.peer, g.workMs));
    return;
  }
  // D4: a tool call IN FLIGHT is progress — the worker is working (UAT:
  // T4 was killed 20m30s after its turn started while it was still
  // progressing). The idle clock only runs while nothing is in flight.
  if (g.activity?.toolInFlight()) return;
  const idleFor = Date.now() - (g.activity?.lastActivityAt() ?? g.startedAt);
  if (idleFor < g.idleMs || g.idle.probing) return;
  void askThenDecide(g);
}
/** Silent for the idle window: ASK the LLM server first, kill only a dead worker. */
async function askThenDecide(g: WatchdogGuards): Promise<void> {
  g.idle.probing = true;
  const decision = await checkSilentWorker(g.peer.tabId, g.idle);
  g.idle.probing = false;
  if (!g.slot?.isCurrent() || g.fired) return;
  // Alive: the idle clock restarts — the next check is one full window later.
  if (!decision.kill) { g.activity?.mark(); return; }
  fire(g, new Error(`WORKER_TIMEOUT: worker ${g.peer.tabId} exceeded ${Math.round(g.idleMs / 1000)}s with no progress — ${decision.reason}`));
}

/** The guard promise that resolves with the cut error. */
function createGuard(guards: WatchdogGuards): Promise<Error> {
  return new Promise<Error>((resolve) => {
    guards.cut = (err: Error) => resolve(err);
  });
}

/** The interval that polls the guards (unrefed — it must not hold the process). */
function startGuardTimer(guards: WatchdogGuards, idleMs: number): ReturnType<typeof setInterval> {
  const span = Math.min(idleMs, totalBudgetMs(guards.workMs) || idleMs);
  const timer = setInterval(() => checkGuards(guards), pollInterval(span));
  if (timer.unref) timer.unref();
  return timer;
}

/** The guards of one turn: the peer, the budgets and the heartbeat. */
function createGuards(
  peer: PeerRegistryEntry, activity: WatchdogActivity | undefined, idleMs: number,
): WatchdogGuards {
  return {
    peer, activity, idleMs,
    workMs: workerBudgetLimits().timeMs,
    startedAt: Date.now(),
    idle: {},
  };
}

/** The outcome of the race between the turn and the guard. */
type TurnOutcome<T> =
  | { kind: 'value'; v: T }
  | { kind: 'error'; e: unknown }
  | { kind: 'cut'; e: Error };

/** Race the turn against the guard promise. */
function raceTurn<T>(p: Promise<T>, guard: Promise<Error>): Promise<TurnOutcome<T>> {
  return Promise.race([
    p.then((v) => ({ kind: 'value' as const, v }), (e) => ({ kind: 'error' as const, e })),
    guard.then((e) => ({ kind: 'cut' as const, e })),
  ]);
}

/** Start the guard of one turn (the lease + the polling timer). */
function startGuard(guards: WatchdogGuards): { guard: Promise<Error>; slot: WatchdogSlot } {
  const slot = claimWatchdogSlot(guards.peer.tabId);
  guards.slot = slot;
  const guard = createGuard(guards);
  const timer = startGuardTimer(guards, guards.idleMs);
  guards.stopTimer = () => clearInterval(timer);
  return { guard, slot };
}

/**
 * Race a worker turn against the idle watchdog AND the work budget.
 *
 * @param p the turn promise
 * @param peer the worker (tab id + workspace root)
 * @param activity optional heartbeat signal (tool events / thinking deltas)
 */
export async function withWorkerWatchdog<T>(
  p: Promise<T>,
  peer: PeerRegistryEntry,
  activity?: WatchdogActivity,
): Promise<T> {
  const ms = workerWatchdogMs();
  if (ms <= 0) return p;
  // Without a heartbeat signal the turn start is the only progress marker.
  const guards = createGuards(peer, activity, ms);
  // SA4E-445 A2: the guard owns the tab until the turn ends. A NEW turn on
  // the same tab disposes this guard — a stale timeout must never silence
  // the turn that follows it.
  const { guard, slot } = startGuard(guards);
  try {
    const outcome = await raceTurn(p, guard);
    if (outcome.kind === 'value') return outcome.v;
    if (outcome.kind === 'error') throw outcome.e;
    return await settleAfterCut(p, outcome.e);
  } finally {
    guards.stopTimer?.();
    slot.dispose();
  }
}
