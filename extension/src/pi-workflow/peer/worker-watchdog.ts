/**
 * SA4E-445 D4 — worker watchdog with a HEARTBEAT (progress-based, not wall-clock).
 *
 * The old watchdog was a plain `setTimeout(ms)` from the turn start: it killed
 * a worker that was WORKING (UAT 2026-11-26: T4 was killed 20m30s after its
 * turn started, while it was still progressing — its last tool call was
 * 12:01:20 and the next blocking `peer_spawn_tab` only started at 12:04:59,
 * i.e. 34 s AFTER the kill). The new watchdog fires only after `ms` of
 * COMPLETE SILENCE — every tool event (start/end) and every thinking delta is
 * a heartbeat, so a worker that keeps working is never killed and a worker
 * that is really stuck is.
 *
 * D1: when the watchdog fires it marks the tab as STOPPED (peer-stop.ts)
 * BEFORE aborting the host, so the extension-side continuation loop stops too
 * (the SDK abort alone can be lost between runs).
 *
 * SA4E-445 fix #9 (gap d): the race carries a SECOND guard — the host-enforced
 * WORK BUDGET of one worker turn (20 minutes by default). It fires even when
 * the worker is busy (UAT: one worker read 81 files and ran 3h39′) and rejects
 * with the distinct WORKER_BUDGET_EXCEEDED message. The idle WORKER_TIMEOUT
 * message and behaviour are unchanged.
 *
 * This file is the PUBLIC FACADE — the implementation lives in the cohesive
 * modules next to it (worker-watchdog-race.ts, -activity.ts, -limits.ts,
 * -types.ts) so every file stays inside the repo standard (≤200 lines/file,
 * ≤20 lines/function). The public API is UNCHANGED — every caller keeps
 * importing from 'worker-watchdog.js'.
 */
export { createWatchdogActivity } from './worker-watchdog-activity.js';

export { workerWatchdogMs, awaitingChildrenWatchdogMs } from './worker-watchdog-limits.js';

export { withWorkerWatchdog } from './worker-watchdog-race.js';

export type { WatchdogActivity } from './worker-watchdog-types.js';
