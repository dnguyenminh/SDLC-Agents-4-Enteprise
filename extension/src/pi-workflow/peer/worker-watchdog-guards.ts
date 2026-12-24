/**
 * The guards of ONE raced worker turn (the model of worker-watchdog-race.ts,
 * kept apart per the "separate models" rule).
 */
import type { PeerRegistryEntry } from './types.js';
import type { WatchdogActivity } from './worker-watchdog-types.js';
import type { WatchdogSlot } from './worker-watchdog-slot.js';
import type { IdleCheckState } from './worker-watchdog-idle.js';

/** The guards of ONE raced worker turn. */
export interface WatchdogGuards {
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
  /** The liveness checks of this turn (worker-watchdog-idle.ts). */
  idle: IdleCheckState;
}
