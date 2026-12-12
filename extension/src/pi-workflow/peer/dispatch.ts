/**
 * SA4E-369 — the §6.2 dispatch loop: auto-run delivery + reply capture.
 * PeerBus delegates here on the NEXT tick after Tick-1 (setImmediate), so the
 * turn execution (governance, model calls — all await-heavy) never interleaves
 * the atomic send section. Registry is the SINGLE source of session-creation
 * inputs (SEC-08); the provenance envelope is stamped by the RECEIVING bus
 * from its own Registry (SEC-01/C1 L1 — anti-spoof).
 *
 * SA4E-445 — this file is now a thin FACADE: the implementation was split into
 * cohesive modules so every file stays inside the repo standard
 * (≤200 lines/file, ≤20 lines/function). The public API is UNCHANGED — every
 * caller keeps importing from 'dispatch.js'.
 */
export { dispatchPeerTurn } from './dispatch-turn.js';
export { requestCoordinatorHelp, buildLoopHelpMessage } from './dispatch-coordinator.js';
/** Re-exported so callers/tests keep ONE import path for the watchdog. */
export { workerWatchdogMs, withWorkerWatchdog } from './worker-watchdog.js';
