/**
 * SA4E-445 FIX — the CONTEXT-USAGE emitter of a worker tab.
 *
 * The chat panel's context gauge is fed by `tab:contextUpdate`, but ONLY for
 * the panel's OWN tab (`getTabId()`). A worker tab runs in its own session
 * host, so its gauge stayed at `tokenCount: 0` forever — while the worker was
 * actually dying of TOKEN_HEADROOM (UAT 2026-11-29: the coordinator showed
 * 5.399/16.384, the three worker tabs showed 0).
 *
 * The worker loop reports the SAME counter the 70% headroom brake measures
 * (`guard.getUsedTokens()`), so the gauge and the brake can never disagree.
 */
import type { PeerBus } from './bus.js';
import type { PeerRegistryEntry } from './types.js';
import type { PeerContextEvent } from './types-events.js';

/** The fallback context window (the same last-resort default the panel uses). */
export const DEFAULT_WORKER_CONTEXT_WINDOW = 128000;

/** The context window of a worker tab (its DETECTED window when known). */
export function workerContextWindow(peer: PeerRegistryEntry): number {
  const detected = peer.nCtxDetected;
  return typeof detected === 'number' && detected > 0 ? detected : DEFAULT_WORKER_CONTEXT_WINDOW;
}

/** Emit the context usage of a worker tab (never breaks the turn). */
export function emitPeerContext(bus: PeerBus, peer: PeerRegistryEntry, tokenCount: number): void {
  const count = Math.max(0, Math.floor(tokenCount));
  if (count <= 0) return;
  const event: PeerContextEvent = {
    tabId: peer.tabId,
    tokenCount: count,
    maxTokens: workerContextWindow(peer),
  };
  try { bus.emit('peer:context', event); } catch { /* never break the turn */ }
}
