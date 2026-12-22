/**
 * SA4E-445 — the shared TYPES of the divide-and-conquer delegation.
 *
 * Extracted from delegation-rounds.ts (fix #7) so the spec builders, the
 * round policy and the summary builder can live in their own files without a
 * circular import. The public API of delegation-rounds.ts is unchanged — it
 * re-exports everything from here.
 */
import type { ParallelWorkerResult } from './types.js';
import type { AgentRunRegistry } from './agent-runs.js';

export interface WorkerSpec {
  role: string;
  task: string;
  title: string;
  /** SA4E-445: verifier workers get a lean host (no skeleton). */
  verifier?: boolean;
  /**
   * SA4E-445 fix #7: the ownership scope. At most ONE live run owns a scope —
   * the round-advance and the spawn path both refuse a second owner.
   */
  scope?: string;
  /** SA4E-445 fix #7: attempt number (1 = first run, 2 = recreate after death). */
  attempt?: number;
  /**
   * SA4E-454 — RECALL an existing (dead-but-still-alive) worker tab instead of
   * spawning a fresh one. When set, the spawn path messages THIS tab (the dead
   * worker's own session) to continue, reusing the context it already built
   * (files read, analysis) — a large token saving over a recreate. The worker's
   * compaction (`compactAndResume`) handles a full context on resume, so even a
   * context-overflow death is recallable. Absent = a normal new-tab spawn.
   */
  recallTabId?: string;
  /** SA4E-454 Part 1: access mode — 'read-only' strips write/edit tools from worker loadout. */
  accessMode?: 'read-only' | 'write';
}

export interface DelegationRound {
  round: number;
  specs: WorkerSpec[];
  results: ParallelWorkerResult[];
}

/** How a worker result must be treated by the round-advance. */
export type WorkerOutcome = 'ok' | 'running' | 'dead' | 'skipped';

/** Context the round-advance needs (scope ownership + death budget). */
export interface RoundContext {
  /** Shared registry — reads the scope ownership and the death streak. */
  registry?: AgentRunRegistry;
  /** Epoch ms when the delegation started (wall-clock budget). */
  startedAt?: number;
  /** Max consecutive deaths tolerated per scope before it is abandoned. */
  maxDeathsPerScope?: number;
  /**
   * SA4E-445 PHẦN 18 (`JJ32`) — the scope FAMILY keys that already have
   * quote-matched findings (`submit_finding` accepted ≥ 1 finding whose quote
   * matched the real source on disk).
   *
   * A worker in this set MUST go through a VERIFIER round even when its final
   * reply text was lost/empty — the verifier is the ONLY thing that may raise a
   * scope to VERIFIED. Optional so every existing caller/test still compiles.
   */
  quoteMatchedScopes?: ReadonlySet<string>;
  /**
   * JJ27 — the real files in scope (from pre-fetch), used to detect scope exhaustion.
   * Keyed by normalized scope.
   */
  realFilesInScope?: Map<string, string[]>;
  /** Workspace root for loading ledger/line ranges (Q4/P5). */
  workspaceRoot?: string;
  /**
   * SA4E-454 P0 — is a worker tab STILL registered in the PeerRegistry? The
   * round policy uses it to RECALL only a tab that truly exists: a user-closed
   * tab is gone from the registry, so recalling it would hit PEER_001 — the
   * policy falls back to a fresh recreate instead. Optional (absent = the
   * legacy run-state-only check) so every existing caller/test still compiles.
   */
  isTabAlive?: (tabId: string) => boolean;
  /**
   * SA4E-445 r23 — the COORDINATOR tab id (the owner of the findings index and
   * of `verified-findings.json`).
   *
   * The round policy needs it to rebuild a verifier brief from the HOST-VERIFIED
   * findings of a scope family when the reply prose is DEAD
   * (`delegation-quote-matched-findings.ts`). Optional so every existing
   * caller/test still compiles.
   */
  sessionId?: string;
}

/** Extra context for a retry/recreate brief (SA4E-445 fix #7). */
export interface RetryContext {
  /** Files the previous attempt already inspected — do NOT re-read them. */
  filesCovered?: readonly string[];
  /** Verified read files with their line ranges (from P5 ledger). Used to format "ALREADY CHECKED" with line ranges. */
  verifiedReadRanges?: readonly { path: string; ranges: readonly { start: number; end: number }[] }[];
  /** Attempt number of the NEW run (2 = recreate after a death). */
  attempt?: number;
  /** True when the previous attempt DIED (the title says "recreate"). */
  death?: boolean;
}
