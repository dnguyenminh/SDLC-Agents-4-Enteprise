/**
 * SA4E-445 D4 + fix #9 (gap d) — the watchdog RACE.
 *
 * TWO guards protect one worker turn:
 *
 *  1. The IDLE watchdog (D4) — a turn with COMPLETE SILENCE for 20 minutes
 *     is stuck: the tab is marked stopped, the host is aborted and the turn
 *     is rejected with WORKER_TIMEOUT. A worker that keeps working is never
 *     killed by this guard (every tool event / thinking delta is a
 *     heartbeat).
 *  2. The WORK BUDGET (fix #9, gap d) — the host-enforced wall-clock ceiling
 *     of ONE worker turn (20 minutes by default). It fires even when the
 *     worker is BUSY: UAT 2026-11-27 the security reviewer read 81 files and
 *     ran 3h39' on ONE scope. The turn is rejected with the distinct
 *     WORKER_BUDGET_EXCEEDED message.
 *
 * SA4E-445 A2 (28.11): the guard is OWNED by its turn
 * (worker-watchdog-slot.ts) and it fires ONCE. Before the fix a hung turn
 * left its polling timer alive forever: the stale guard fired again and
 * again and silenced the NEXT turn on the same tab (the new turn was killed
 * by a timeout that belonged to the old one).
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

/** The guards of ONE raced worker turn. */
interface WatchdogGuards {
  /** The worker (tab id + workspace root). */
  peer: PeerRegistryEntry;
  /** The heartbeat of the turn (tool events / thinking deltas). */
  activity?: WatchdogActivity;
  /** The idle budget (ms) — no progress for that long means stuck. */
  idleMs: number;
  /** The work budget (ms) — the whole turn may not run longer. */
  workMs: number;
  /** When the turn started (ms). */
  startedAt: number;
  /** Resolves with the cut error. */
  cut?: (err: Error) => void;
  /** The lease of this guard (a stale guard may not fire). */
  slot?: WatchdogSlot;
  /** The guard already fired (the cut happens exactly once). */
  fired?: boolean;
  /** Stops the polling. */
  stopTimer?: () => void;
}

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
  if (idleFor < g.idleMs) return;
  fire(g, new Error(`WORKER_TIMEOUT: worker ${g.peer.tabId} exceeded ${Math.round(g.idleMs / 1000)}s with no progress`));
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
