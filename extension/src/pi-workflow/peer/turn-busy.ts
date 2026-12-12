/**
 * Group C (design-c §3.3): a USER turn makes its tab `busy` in the peer registry, from ENQUEUE (not from
 * start), so a peer request to a tab that has a user message queued or running gets PEER_012 instead of a
 * concurrent peer turn. The release is bound to the RACED promise (`Promise.race([run, cancelled])`), so a
 * user cancel frees the tab even if a half-open socket never lets `run` settle.
 */
import { logger } from '../../logger.js';
import { peekPeerRuntime } from './runtime.js';
import type { PeerRegistry } from './registry.js';

export interface UserTurnToken {
  /**
   * Binds the release to the raced promise (settles on normal end, error AND cancel). If `run` settles
   * later than the release, a warning (tab id only) is logged. Call once, when the turn starts.
   */
  bindRun(raced: Promise<unknown>, run?: Promise<unknown>): void;
  /** Safety net: releases only if `bindRun` was never called (queued-then-cancelled, sync throw). */
  releaseIfUnbound(): void;
}

/** Acquires the `user-turn` busy token for `tabId`. No-op without a runtime. */
export function acquireUserTurnToken(tabId: string, registry: PeerRegistry | undefined = peekPeerRuntime()?.registry): UserTurnToken {
  const rel = registry?.acquireBusy(tabId, 'user-turn') ?? ((): void => undefined);
  let bound = false;
  let done = false;
  const release = (): void => { done = true; rel(); };
  return {
    bindRun(raced, run) {
      bound = true;
      void raced.then(release, release);
      if (run) {
        const late = (): void => { if (done) logger.warn('user turn settled after release', { tabId }); };
        void run.then(late, late);
      }
    },
    releaseIfUnbound() {
      if (!bound) release();
    },
  };
}
