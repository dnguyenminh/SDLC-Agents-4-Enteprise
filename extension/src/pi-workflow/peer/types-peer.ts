/**
 * SA4E-369 — peer REGISTRY shapes: the registry entry (the single source of
 * the session-creation inputs), its registration input and the list row.
 * (Split out of types.ts — "separate models" rule, TDD §4.2.)
 */
export type PeerStatus = 'idle' | 'busy';

/** SEC-01/C1 L2 — origin tag of the turn executing a prompt. */
export type PeerTurnOrigin = 'user' | 'peer';

/** Shared mutable cell carrying the CURRENT turn's origin (read by the gate). */
export interface TurnOriginTracker {
  current: PeerTurnOrigin;
}

export interface PeerRegistryEntry {
  tabId: string; // UUID v4; never 'default' (BR-2)
  workspaceRoot: string; // D1: part of session key workspaceRoot+tabId
  providerId: string; // v1.1 SEC-08: session-creation inputs live ON the registry
  configuredModelId: string;
  activeAgentId: string;
  agentName: string;
  role: string;
  capabilities: string[];
  /** SA4E-391 peer collaboration: free-form "what I do / ask me for …" blurb
   *  from the agent file — peers read it to pick the right collaborator. */
  advertise?: string;
  model: string;
  status: PeerStatus; // busy set BEFORE first token; idle after terminal capture
  registeredAt: string; // ISO 8601
  lastActivityAt: string; // ISO 8601; updated on each inbound turn start
  /**
   * SA4E-445 item 1: persona markdown body (agent specialty system prompt)
   * captured at spawn time so the worker host injects it into the system
   * prompt instead of running with the generic workspace prompt.
   */
  personaBody?: string;
  /**
   * SA4E-445 item 3: true when this tab was created by peer_spawn_tab /
   * peer_spawn_parallel. Drives the explicit peer-tool loadout decision
   * (workers get no peer_* tools; the user tab keeps them on all tiers).
   */
  spawnedByPeer?: boolean;
  /**
   * SA4E-445: true for verifier workers (round-2 finding verification). Their
   * host skips the skeleton — they verify cited file:line, not navigate the repo.
   */
  isVerifier?: boolean;
  /**
   * SA4E-445 P2 (§11.9): true for READ-ONLY review workers — their host
   * loadout strips write/edit/shell so a review tier cannot mutate the repo.
   */
  readOnly?: boolean;
  /**
   * SA4E-445: recursion depth. 0 = user tab, 1 = worker spawned by the user,
   * 2 = sub-worker spawned by a worker, … Capped by MAX_PEER_DEPTH so the
   * parent↔subagent delegation stays a bounded tree, not an infinite fan-out.
   */
  depth?: number;
  /** Group C: tab that spawned this one (ancestry for reverse requests). */
  parentTabId?: string;
  /** EBV: 'verify' enables evidence-backed verification (cursor + ledger) for this tab. */
  ebvMode?: 'verify';
  /** Group C: ISO time of the last idle→busy transition (registry-owned). */
  busySince?: string;
  /**
   * SA4E-445 / A8 — the REAL context window of this tab's model.
   *
   * A worker tab inherits it from a tab that runs the SAME model (the
   * coordinator usually detected it first). Without the inheritance the
   * worker started with the 128 000-token default and overflowed the real
   * 16 384-token window on its first turn.
   */
  nCtxDetected?: number;
}

/** register() input — lifecycle timestamps are owned by the registry. */
export type PeerRegistryRegistration = Omit<
  PeerRegistryEntry,
  'tabId' | 'registeredAt' | 'lastActivityAt'
>;

/** peer_list() row (deep-copied snapshot + self flag). */
export interface PeerInfo {
  tabId: string;
  agentName: string;
  role: string;
  capabilities: string[];
  /** SA4E-391: free-form capability blurb for peer selection (optional). */
  advertise?: string;
  model: string;
  status: PeerStatus;
  self: boolean;
}
