/**
 * SA4E-369 — peer TASK + THREAD shapes: the task envelope, its states, the
 * error envelope and the pair-thread records.
 * (Split out of types.ts — "separate models" rule, TDD §4.2.)
 */
import type { PeerTurnOrigin } from './types-peer.js';

export type PeerErrorCode =
  | 'PEER_001'
  | 'PEER_002'
  | 'PEER_003'
  | 'PEER_004'
  | 'PEER_005'
  | 'PEER_006'
  | 'PEER_007'
  | 'PEER_008'
  | 'PEER_009'
  | 'PEER_010'
  | 'PEER_011'
  | 'PEER_012'
  | 'PEER_013'
  /** SA4E-445 D2: the CALLER identity/workspace is unknown — spawn is refused. */
  | 'PEER_014'
  /** SA4E-445 fix #7: the scope already has a LIVE owner — no duplicate worker. */
  | 'PEER_015';

export interface PeerError {
  code: PeerErrorCode;
  message: string;
  details?: Record<string, unknown>;
}

export type PeerTaskState = 'queued' | 'running' | 'completed' | 'failed' | 'cancelled';
export type PeerTaskMode = 'blocking' | 'async';
/** Terminal set is exactly {completed, failed, cancelled} (AC2, I-7). */
export type PeerTaskTerminalState = 'completed' | 'failed' | 'cancelled';

export interface PeerTask {
  taskId: string; // 't-' + UUID v4
  fromTabId: string;
  toTabId: string; // ≠ fromTabId; exists in registry at creation
  message: string;
  /** SA4E-391 multimodal: images the sender attached to the turn that issued
   *  this peer_send — forwarded to the receiving tab's model so a vision peer
   *  can actually read them (text-only envelope could never carry pixels). */
  images?: import('../session-host/types.js').TurnImage[];
  mode: PeerTaskMode;
  state: PeerTaskState;
  /** v1.1 SEC-01/C1 L2 — audit tag distinguishing peer-triggered turns. */
  turnOrigin?: PeerTurnOrigin;
  reply?: string; // set on completed
  error?: PeerError; // set on failed/cancelled
  /** SA4E-445: this task is an INTERNAL continuation (self-turn) of `continuationOf`. */
  continuationOf?: string;
  /** SA4E-445: internal task (not a peer_send) — bypasses self-check/guards. */
  internal?: boolean;
  /**
   * SA4E-445 Z5 (claim-check): the KB id of the task brief. The HOST hydrates
   * it in the child tab BEFORE the first model call (0 tool turns).
   */
  taskKbId?: number | null;
  /** SA4E-445 Z5: the local copy of the task brief (the KB-outage fallback). */
  localTaskPath?: string;
  /**
   * SA4E-445 AA2: the UI text of the brief (the wire message is the
   * claim-check pointer — the receiving tab shows THIS to the user).
   */
  uiPreview?: string;
  createdAt: string;
  startedAt?: string; // set on queued→running
  completedAt?: string; // set on any terminal transition
}

export type PeerMessageDirection = 'inbound' | 'outbound';

export interface PeerMessage {
  direction: PeerMessageDirection;
  fromTabId: string;
  toTabId: string;
  taskId?: string;
  content: string; // in-memory only (BR-12)
  at: string; // ISO 8601
}

export interface PeerThread {
  threadKey: string; // normalized unordered pair: sorted 'tabA|tabB'
  maxEntries: number; // THREAD_MAX_ENTRIES = 50
  messages: PeerMessage[]; // FIFO — evict from front when length > maxEntries
}

export interface PairGuardState {
  pairKey: string;
  pingpongTurns: number; // consecutive agent→agent turns; cap MAX_PINGPONG_TURNS = 5
  lastOrigin: 'agent' | 'user';
}

/** peer_send result envelope (pi-a2a a2a_call-compatible shape, D4). */
export interface SendResult {
  taskId: string;
  state: PeerTaskState;
  reply?: string;
  error?: PeerError;
}

/** peer_status result — deep-copied, side-effect free (UC-3 AF-1). */
export interface PeerStatusResult {
  taskId: string;
  state: PeerTaskState;
  reply?: string;
  fromTabId: string;
  toTabId: string;
  createdAt: string;
  startedAt?: string;
  completedAt?: string;
  turnOrigin?: PeerTurnOrigin;
  error?: PeerError;
}

export interface PeerListResult {
  peers: import('./types-peer.js').PeerInfo[];
}

/** pi-a2a-shaped error envelope (D4 §3.5) — error.code + error.message. */
export interface PeerErrorEnvelope {
  error: PeerError;
}
