/**
 * SA4E-445 FIX — is this peer tab a LEAF review worker?
 *
 * The leaf worker (read-only / small tier) has a 16K window and a minimal
 * loadout (4 tools). The "PLAN FIRST — Activity & Sequence Diagram" block
 * (~1.3K chars / ~330 tokens) describes the COMPACTION PIPELINE of the
 * framework — irrelevant to a reviewer that only reads code, and it was
 * pushed into EVERY worker (UAT 2026-11-29, tab `5b3ef1f3`).
 *
 * The rule mirrors `isLeafReviewWorker` (session-host/loadout.ts): a peer
 * worker on a small tier OR any read-only peer worker.
 */
import { SMALL_TIER_NCTX } from './worker-budget.js';
import type { PeerRegistryEntry } from './types.js';

/** True when the peer tab is a leaf review worker (no plan diagram needed). */
export function isLeafWorkerPeer(peer: PeerRegistryEntry): boolean {
  if (!peer.spawnedByPeer) return false;
  const nCtx = peer.nCtxDetected;
  const smallTier = typeof nCtx === 'number' && nCtx > 0 && nCtx <= SMALL_TIER_NCTX;
  return smallTier || peer.readOnly === true;
}
