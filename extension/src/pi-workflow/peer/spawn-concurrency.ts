/**
 * SA4E-454 1D-4b — the concurrency limit + 429 pacing of a parallel spawn.
 *
 * (SA4E-445 move-out of tab-tools.ts.) The limit now reads the REAL
 * `harness.cloudMaxConcurrency` setting (default 3, local LLMs stay at 2)
 * and a per-caller pacing state: when a spawned worker dies with a 429, the
 * NEXT spawns of that caller run solo (`1`) and are staggered 2s–5s apart
 * until the pacing window expires or a clean run resets it.
 */
import { getCloudMaxConcurrency } from '../../config/harness-settings.js';
import { getSessionHostGatewayContext } from './session-gateway.js';
import { isLocalLlm } from './spawn-register.js';
import type { PeerBus } from './bus.js';

/** Local LLMs are slow ⇒ fixed low limit (never reads the cloud setting). */
export const LOCAL_CONCURRENCY_LIMIT = 2;
/** While a 429 pacing hit is active the next spawns of the caller run SOLO. */
export const PACING_CONCURRENCY_LIMIT = 1;
/** Stagger delay bounds (ms) between spawns while pacing is active. */
export const STAGGER_MIN_MS = 2_000;
export const STAGGER_MAX_MS = 5_000;
/** How long one 429 pacing hit lasts (ms). */
const PACING_WINDOW_MS = 60_000;

/** The pacing state of one caller tab. */
interface PacingEntry { hits: number; activeUntil: number }

/** The pacing state per caller tab (the 429 hits of its spawned workers). */
const pacingByTab = new Map<string, PacingEntry>();

/** True when the text looks like a rate-limit (429) failure. */
export function is429Text(text: string): boolean {
  return /429|too many requests|rate.?limit/i.test(text);
}

/** True while a pacing hit of the caller is still inside its window. */
function pacingActive(callerTabId: string): boolean {
  const entry = pacingByTab.get(callerTabId);
  return Boolean(entry && Date.now() < entry.activeUntil);
}

/** Record a 429 hit of one spawned worker — pacing starts for the caller. */
export function record429Hit(callerTabId: string): void {
  const hits = (pacingByTab.get(callerTabId)?.hits ?? 0) + 1;
  pacingByTab.set(callerTabId, { hits, activeUntil: Date.now() + PACING_WINDOW_MS });
}

/** The stagger delay (ms) before the next spawn of this caller (0 = none). */
export function getStaggerDelay(callerTabId: string): number {
  const entry = pacingByTab.get(callerTabId);
  if (!entry || Date.now() >= entry.activeUntil) return 0;
  return Math.min(STAGGER_MAX_MS, STAGGER_MIN_MS + (entry.hits - 1) * 1_000);
}

/** Clear the pacing state of a caller (its spawn run had no 429). */
export function resetPacingState(callerTabId: string): void {
  pacingByTab.delete(callerTabId);
}

/**
 * SA4E-454 1D-4b — the concurrency limit of a parallel spawn: local LLM ⇒ 2;
 * cloud ⇒ `harness.cloudMaxConcurrency` (default 3), but 1 while a 429
 * pacing hit of this caller is still active.
 */
export function resolveConcurrencyLimit(bus: PeerBus, callerTabId: string): number {
  const callerEntry = bus.deps.registry.getEntry(callerTabId);
  const ctx = getSessionHostGatewayContext();
  if (isLocalLlm(callerEntry, ctx)) return LOCAL_CONCURRENCY_LIMIT;
  if (pacingActive(callerTabId)) return PACING_CONCURRENCY_LIMIT;
  return getCloudMaxConcurrency();
}

/**
 * SA4E-454 review P2 — note ONE worker result MID-BATCH: a 429 error paces the
 * caller IMMEDIATELY (before the batch settles), so the workers still waiting
 * in the same `peer_spawn_parallel` get the 2s–5s stagger right away.
 */
export function noteWorkerResult429(callerTabId: string, error: string | undefined): void {
  if (error && is429Text(error)) record429Hit(callerTabId);
}
