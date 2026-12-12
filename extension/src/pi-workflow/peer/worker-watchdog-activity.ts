/**
 * SA4E-445 D4 — the heartbeat of one worker turn.
 *
 * (Split out of worker-watchdog.ts — one concern per file.)
 */
import type { WatchdogActivity } from './worker-watchdog-types.js';

/** Create the per-turn activity signal. */
export function createWatchdogActivity(): WatchdogActivity {
  let last = Date.now();
  let inFlight = 0;
  return {
    mark: () => { last = Date.now(); },
    toolStart: () => { inFlight++; last = Date.now(); },
    toolEnd: () => { if (inFlight > 0) inFlight--; last = Date.now(); },
    toolInFlight: () => inFlight > 0,
    lastActivityAt: () => last,
  };
}
