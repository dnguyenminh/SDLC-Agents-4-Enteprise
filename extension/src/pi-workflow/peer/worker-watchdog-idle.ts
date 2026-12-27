/**
 * The IDLE decision of the worker watchdog: after the idle window of COMPLETE
 * silence, ASK whether the worker is still alive and working before killing.
 *
 * User rule (2026-12-24): "the coordinator asks the worker after 20 minutes
 * whether it is still alive and active, then decides to kill".
 *   - `active`  (the LLM is processing and made progress) → keep the worker:
 *               the idle clock restarts, the next check is one window later;
 *   - `unknown` (no slot API, e.g. a cloud provider) → ONE extra window of
 *               grace, then a still-silent worker is killed;
 *   - `idle` / `unreachable` → killed (WORKER_TIMEOUT, with the probe reason).
 */
import { debugLog } from '../../debug-logger.js';
import { probeWorkerLiveness, type LivenessProbe } from '../session-host/worker-liveness-probe.js';
import { publishLivenessNotice } from './worker-liveness-notice.js';
import type { PeerRegistryEntry } from './types.js';

/** The per-turn memory of the liveness checks. */
export interface IdleCheckState {
  /** A probe is running (the interval must not start a second one). */
  probing?: boolean;
  /** The progress fingerprint of the previous probe. */
  lastProgress?: string;
  /** How many `unknown` grace windows were granted. */
  unknownGraces?: number;
  /** How many checks kept the worker alive (for the log line). */
  extensions?: number;
}

/** What the watchdog does after one liveness check. */
export type IdleDecision = { kill: false } | { kill: true; reason: string };

/** The probe implementation (swappable by tests). */
export type LivenessProbeFn = (previousProgress?: string) => Promise<LivenessProbe>;
/** Test hook: replace the LLM-server probe (undefined = the real one). */
let probeOverride: LivenessProbeFn | undefined;
export function setLivenessProbeForTests(fn: LivenessProbeFn | undefined): void { probeOverride = fn; }

/** Decide from one probe result (pure — the state is updated in place). */
export function decideFromProbe(probe: LivenessProbe, state: IdleCheckState): IdleDecision {
  if (probe.verdict === 'active') {
    state.lastProgress = probe.progress;
    state.extensions = (state.extensions ?? 0) + 1;
    return { kill: false };
  }
  if (probe.verdict === 'unknown' && (state.unknownGraces ?? 0) < 1) {
    state.unknownGraces = (state.unknownGraces ?? 0) + 1;
    return { kill: false };
  }
  return { kill: true, reason: probe.detail };
}

/**
 * Run ONE liveness check of a silent worker.
 * @param peer the worker (its tab + the coordinator tab that sees the notice)
 * @param state the per-turn check memory
 * @param probe the probe (default: the LLM server probe)
 */
export async function checkSilentWorker(
  peer: PeerRegistryEntry, state: IdleCheckState, probe: LivenessProbeFn = probeOverride ?? probeWorkerLiveness,
): Promise<IdleDecision> {
  let result: LivenessProbe;
  try {
    result = await probe(state.lastProgress);
  } catch (err) {
    result = { verdict: 'unreachable', detail: `liveness probe failed: ${(err as Error).message}` };
  }
  const decision = decideFromProbe(result, state);
  publishLivenessNotice(peer, result, { kill: decision.kill, check: state.extensions ?? 0, ...(decision.kill ? { reason: decision.reason } : {}) });
  debugLog(`[WorkerWatchdog] worker ${peer.tabId} silent — liveness=${result.verdict} (${result.detail}) → ${decision.kill ? 'KILL' : `keep (check #${state.extensions ?? 0})`}`);
  return decision;
}
