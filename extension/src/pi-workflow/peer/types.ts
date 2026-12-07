/**
 * SA4E-369 — peer module types. Single source of truth for all peer_* shapes
 * (TDD §4.2, "separate models" rule). Everything here is in-memory only
 * (BR-12, D5): no persistence, no network (AC7).
 *
 * The declarations live in focused sibling modules (one concern per file);
 * this file stays the ONE public import path — every consumer keeps importing
 * from './types.js' unchanged.
 */
export type {
  PeerStatus,
  PeerTurnOrigin,
  TurnOriginTracker,
  PeerRegistryEntry,
  PeerRegistryRegistration,
  PeerInfo,
} from './types-peer.js';

export type {
  PeerErrorCode,
  PeerError,
  PeerTaskState,
  PeerTaskMode,
  PeerTaskTerminalState,
  PeerTask,
  PeerMessageDirection,
  PeerMessage,
  PeerThread,
  PairGuardState,
  SendResult,
  PeerStatusResult,
  PeerListResult,
  PeerErrorEnvelope,
} from './types-task.js';

export type {
  PeerInboundEvent,
  PeerTurnSettledEvent,
  PeerProgressEvent,
  PeerToolLiveEvent,
  PeerReplyEnvelopeEvent,
  PeerContextEvent,
} from './types-events.js';

export type {
  ParallelWorkerConfig,
  ParallelWorkerResult,
  SpawnParallelResult,
  GuardVerdict,
} from './types-worker.js';

export type {
  PeerSessionTurnExecutor,
  PeerSessionRequest,
  PeerProviderContext,
  PeerSessionGateway,
  PeerToolApprovalRequest,
  PeerToolApprovalHandler,
} from './types-session.js';

export type { SpawnTabOptions, PeerSpawnedTab, PeerTabManager } from './tab-types.js';
