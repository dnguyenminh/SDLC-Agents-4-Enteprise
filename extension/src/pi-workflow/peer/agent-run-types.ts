/**
 * SA4E-445 fix #7 — the DATA TYPES of the agent-run registry.
 *
 * Extracted from agent-runs.ts (fix #7) so every file stays inside the
 * 200-line budget. The registry re-exports every symbol here — the public
 * API of `agent-runs.js` is unchanged for every caller.
 */

/** Lifecycle of one delegated agent run. */
export type AgentRunState = 'spawning' | 'running' | 'finished' | 'dead' | 'cancelled';

/** Why a run died (the parent recreates the agent once, then gives up). */
export type AgentDeathKind = 'rejected' | 'crashed' | 'cancelled' | 'context-overflow';

/** One delegated agent run — the unit the registry tracks. */
export interface AgentRun {
  runId: string;
  tabId: string;
  taskId?: string;
  parentTabId: string;
  role: string;
  /** Normalised ownership key — at most ONE live run owns a scope. */
  scope: string;
  title: string;
  round: number;
  /** 1 = first run, 2 = recreate after a death. */
  attempt: number;
  state: AgentRunState;
  startedAt: string;
  endedAt?: string;
  filesCovered: string[];
  error?: string;
  deathKind?: AgentDeathKind;
  /**
   * SA4E-445 Z5 (claim-check): the KB id of the OUTBOUND task brief.
   * It is stamped together with the `tabId` and purged with the session —
   * a worker that died half-way still owns a `taskKbId` in the registry.
   */
  taskKbId?: number | null;
  /** The local copy of the task brief (survives a KB outage). */
  localTaskPath?: string;
  /**
   * SA4E-445 Z5: the KB id of the reply (it IS the findings index `kbId`).
   * `null` when the KB ingest failed — the local copy still exists.
   */
  replyKbId?: number | null;
  /** The local copy of the reply (the findings file on disk). */
  localReplyPath?: string;
  /** SA4E-445 Z5: this run is a VERIFIER (its findings are verdicts). */
  verifier?: boolean;
}

/** A run still owns its scope (spawning or running). */
export const LIVE_AGENT_STATES: ReadonlySet<AgentRunState> = new Set(['spawning', 'running']);

/** Filter for `list()`. */
export interface AgentRunFilter {
  parentTabId?: string;
  scope?: string;
  states?: readonly AgentRunState[];
}

/** Normalise a scope into an ownership key (trim, drop trailing slash, lower-case). */
export function normalizeScopeKey(scope: string): string {
  return (scope ?? '').trim().replace(/[\\/]+$/, '').toLowerCase();
}

/** Classify a raw failure message into a death kind. */
export function deathKindOf(error: string | undefined): AgentDeathKind {
  const text = (error ?? '').toUpperCase();
  if (text.includes('CONTEXT_OVERFLOW') || text.includes('EXCEED_CONTEXT_SIZE')) return 'context-overflow';
  if (text.includes('CANCEL')) return 'cancelled';
  return 'rejected';
}
