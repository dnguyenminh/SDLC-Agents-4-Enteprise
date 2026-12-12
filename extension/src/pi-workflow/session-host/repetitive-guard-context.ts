/**
 * SA4E-445 — the CONTEXT shared by the helpers of the repetitive tool-call
 * guard (the state + the collaborators of one guard instance).
 *
 * (Split out of repetitive-tool-call-guard.ts — one concern per file.)
 */
import type { SessionTurnHooks } from './turn-guards.js';
import type { LedgerFile } from '../peer/evidence-ledger.js';
import type { FailureClassTracker } from './failure-class-tracker.js';
import type { ToolActivityDigest } from './turn-tool-digest.js';
import type { GuardState } from './repetitive-guard-state.js';

/** Everything the guard helpers need. */
export interface GuardContext {
  /** The mutable state of the guard. */
  state: GuardState;
  /** The failure CLASS tracker (same class, any args). */
  classTracker: FailureClassTracker;
  /** The bounded digest of the real tool activity. */
  digest: ToolActivityDigest;
  /**
   * The evidence ledger of the turn — the record of what the turn REALLY read.
   * Loaded when the turn records evidence (every worker turn) or in EBV verify
   * mode. SA4E-445 reviewer fix #1: this is NOT the EBV cursor any more.
   */
  ledger?: LedgerFile;
  /**
   * EBV verify mode — the cursor ADVANCES on an empty search instead of
   * tripping. Verifier only: a Round-1 worker must still trip
   * REPETITIVE_EMPTY_SEARCH even though it writes the same ledger.
   */
  ebvMode: boolean;
  /** The hooks of the turn (the trip message reaches the model). */
  hooks: SessionTurnHooks;
  /** The live agent session (the trip aborts it). */
  session: unknown;
  /** The session id (the evidence store needs it). */
  sessionId?: string;
  /** The workspace root (the evidence store needs it). */
  workspaceRoot?: string;
  /** The batch brakes are opt-in (explicit callers only). */
  enforceBudgets: boolean;
  /** The cap of tool calls per batch. */
  maxCalls: number;
  /** The usable context budget (the headroom brake needs it). */
  usableBudget: number;
  /** The ratio of the context budget that may be used. */
  headroomRatio: number;
  /** Stop the turn (the circuit breaker). */
  trip: (toolName: string, customMessage?: string) => void;
  /** Trip when the token headroom is exhausted; true when the turn must stop. */
  checkTokenHeadroom: (toolName: string) => boolean;
}
