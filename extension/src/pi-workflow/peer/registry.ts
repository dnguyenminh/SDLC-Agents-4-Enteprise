/**
 * SA4E-369 — PeerRegistry (D3, SEC-08): the single source of truth for tab
 * identity + session-creation inputs. In-memory Map only (BR-12); no locks
 * (C-6 single-threaded host). Invariants: I-1 idempotent register, I-3
 * update-then-emit, I-4 deep-copy snapshots.
 *
 * Group C: `status` is derived. Busy reasons are ref-counted tokens
 * (`acquireBusy`) plus a legacy mark (`setStatus('busy')`); the private
 * `recompute` is the ONLY writer of `status` and `busySince`.
 *
 * Main entry point — re-exports from sub-modules.
 */
export { PeerRegistry } from './registry-core.js';
export { peekState, peekIdentity, detectedNCtxForModel, snapshot, childrenOf, findIdleChild } from './registry-queries.js';
export { resolveTabId } from './registry-resolve.js';
export { buildPeerIdentityView, buildPeerStateView } from './registry-views.js';
export type { PeerIdentityView, PeerStateView } from './registry-views.js';
export type { BusyReason } from './registry-busy.js';
export type { PeerInfo, PeerRegistryEntry, PeerRegistryRegistration, PeerStatus } from './types.js';