/**
 * SA4E-445 D4 — the watchdog ACTIVITY contract (the heartbeat signal).
 *
 * (Split out of worker-watchdog.ts — "separate models" rule; the facade keeps
 * the public API unchanged.)
 */

/** Progress signal of one worker turn (tool events + thinking deltas). */
export interface WatchdogActivity {
  /** Record progress — resets the idle clock. */
  mark(): void;
  /** A tool call started (it is in flight — the worker is working). */
  toolStart(): void;
  /** The tool call finished. */
  toolEnd(): void;
  /** True while at least one tool call is in flight. */
  toolInFlight(): boolean;
  /** Timestamp (ms) of the last recorded progress. */
  lastActivityAt(): number;
}
