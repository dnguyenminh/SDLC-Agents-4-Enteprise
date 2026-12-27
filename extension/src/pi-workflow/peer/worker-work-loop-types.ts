/**
 * SA4E-445 — the worker work-loop CONTRACTS (the models of the loop).
 *
 * (Split out of worker-work-loop.ts — the repo standard keeps the models in
 * their own file; worker-work-loop.ts stays the public FACADE.)
 */
import type { PeerSessionTurnExecutor } from './types.js';
import type { CompactionLlm } from './worker-compaction-llm.js';
import type { CompactionSummary } from './models/compaction-summary.js';

export interface WorkerLoopSessionContext {
  sessionId?: string;
  workspaceRoot?: string;
  /**
   * SA4E-445 PHẦN 9 (CC4) — the fail-open LLM of the worker session.
   *
   * It is used ONLY for the compaction digest (RUN-LOG #43/#44): the digest
   * is the summary of the thinking that the eviction is about to destroy. No
   * LLM → the deterministic heuristic takes over (fail-open).
   */
  llm?: CompactionLlm;
  /**
   * SA4E-445 D1: the tab was stopped (watchdog timeout / user cancel) — the
   * loop MUST NOT start another continuation turn. The SDK abort alone is not
   * enough: it can be lost between runs, and this loop is extension-side.
   */
  shouldStop?: () => boolean;
  /**
   * SA4E-445 W1: the last substantive thinking block of the FIRST turn (the
   * turn that runs BEFORE this loop). A small model can spend the whole output
   * budget on thinking and then emit only intent chatter ("Let me read…"); the
   * fallback keeps that analysis instead of losing it.
   */
  initialThinking?: string;
  /** SA4E-445: the worker's task (objective of the compaction block). */
  task?: string;
  /**
   * SA4E-445 BB1 — the NARROW SCOPE of the worker (its own directory).
   *
   * The forced report turn carries it, so a worker with a compressed context
   * (`in = 79 tok`) still knows which files it is allowed to cite.
   */
  scope?: string;
  /** SA4E-445: the worker's role (requirements of the compaction block). */
  role?: string;
  /** SA4E-445: the coordinator tab id (the verified findings live under it). */
  parentTabId?: string;
  /** SA4E-445 X5: the worker's real context window (small-tier file budget). */
  nCtx?: number;
  /**
   * SA4E-454 m3 Bug #4: true for VERIFIER workers (round-2 finding
   * verification) — they get a tighter exploration budget (20 tool calls
   * OR 240_000 ms) and then run the verdict synthesis turn straight away.
   */
  isVerifier?: boolean;
  /**
   * SA4E-454 dot 8.4: the model output ceiling (`model.maxOutputTokens ||
   * budget.reserveOutput`) — the thinking cap crosses it with 55%/60% so the
   * report text always keeps 40–45% of the output budget. Undefined when the
   * peer context does not know it (the usable-based bound then dominates).
   */
  maxOutputTokens?: number;
  /**
   * SA4E-445 FIX: report the context counter after every turn (the UI gauge
   * of the WORKER tab — it used to stay at 0 because the panel only reported
   * its OWN tab).
   */
  onContext?: (usedTokens: number) => void;
}

/** The result of ONE worker turn. */
export interface WorkerTurnResult {
  text?: string;
  toolCalls?: ReadonlyArray<unknown>;
  stopReason?: string;
  tripped?: boolean;
  tripReason?: string;
  /**
   * SA4E-445 FIX — the ABSOLUTE context estimate of the worker session after
   * this turn (the counter the 70% headroom brake uses). The loop hands it
   * to the next turn, so the token headroom is a budget of the WHOLE worker
   * run.
   */
  usedTokens?: number;
}

/** Executor result with a guaranteed final text (the worker's report). */
export type WorkerFinalResult = WorkerTurnResult & { text: string };

/** The promptTurn seam of the worker loop. */
export type WorkerPromptTurn = PeerSessionTurnExecutor['promptTurn'];

/** Why a host budget stopped the continuation loop. */
export interface WorkerBudgetStop {
  /** Which budget was exhausted (SA4E-454 m3: 'tools' = the verifier tool-call cap). */
  kind: 'time' | 'files' | 'tools';
  /** The budget that was exhausted (ms for time, files for files). */
  limit: number;
  /** How much of the budget was consumed. */
  used: number;
}

/** The mutable state of ONE worker work loop. */
export interface WorkerLoopState {
  /** The merged result of every turn so far. */
  result: WorkerFinalResult;
  /** The cumulative number of tool calls. */
  totalTools: number;
  /** The consecutive tool-less turns. */
  idle: number;
  /** The consecutive batch-checkpoint continuations. */
  checkpoints: number;
  /** When the work-budget clock started (ms). */
  startedAt: number;
  /** The budget that stopped the loop (undefined while within budget). */
  budgetStop?: WorkerBudgetStop;
  /** SA4E-445 W1: the last substantive thinking block (fallback when text is intent-only). */
  lastThinking?: string;
  /** SA4E-445: how many compaction blocks the loop has emitted. */
  compactionCount?: number;
  /**
   * SA4E-445 FIX (UAT 2026-11-30): the number of headroom trips OBSERVED by
   * the loop. The compaction block is published ONCE per trip.
   */
  headroomTrips?: number;
  /**
   * SA4E-445 FIX (UAT 2026-11-30): the LAST headroom trip that got a
   * compaction block (0 = none). A trip is published exactly once.
   */
  compactedTrip?: number;
  /**
   * SA4E-445 PHẦN 9 (CC4) — the digest of the CURRENT trip (LLM or heuristic).
   *
   * The digest is computed ONCE per trip: the published block and the prompt
   * injection carry the SAME content (and the worker pays for ONE LLM call).
   */
  compactionSummary?: CompactionSummary;
  /** The trip the cached digest belongs to. */
  compactionSummaryTrip?: number;
  /**
   * SA4E-445 Vòng 6.2 (HM2): the number of LLM calls the compaction made
   * (the rolling-fold calls + the digest call). It is the EVIDENCE that the
   * compaction stayed inside its latency budget.
   */
  compactionLlmCalls?: number;
  /**
   * SA4E-445 Vòng 6.2 (HM2): the wall-clock (ms) the compaction spent.
   */
  totalCompactionMs?: number;
  /**
   * SA4E-445 Vòng 6.2 (bổ sung): the number of ROLLING-FOLD passes (0 = the
   * fast path — the thinking already fitted the digest cap).
   */
  compactionFoldPasses?: number;
  /**
   * SA4E-445 Vòng 6.2 (TA fix F9): the number of trips whose fold FAILED
   * (the ratio guard rejected the reply ⇒ the heuristic carried the trip).
   */
  compactionFoldFailed?: number;
  /**
   * SA4E-445 Vòng 6.2 (HM4): the number of digests the LLM REALLY wrote
   * (`source === 'llm'`) — the blind spot of the metrics is closed.
   */
  digestLlmSucceeded?: number;
  /**
   * SA4E-445 Vòng 6.2 (HM4): the number of digests that fell back to the
   * heuristic (or to the empty digest) — `source !== 'llm'`.
   */
  digestFallbackCount?: number;
  /** SA4E-445 FIX: the context counter the whole worker loop ended at. */
  usedTokens?: number;
  /**
   * SA4E-454 dot 8.5 Muc 3: the REAL `session.compact()` cycles of this run
   * (max `MAX_COMPACTION_CYCLES`). A successful cycle SHRINKS the context
   * (`24K → 5K`) and the loop CONTINUES from the `Next Move` section.
   */
  compactionCycles?: number;
  /**
   * SA4E-454 dot 8.5 Muc 3 — Nhánh B: an `aborted` (thinking-cap) turn below
   * the 80% high-water continues ONCE with the tools OPEN (no compact, no
   * synthesis) — the per-step cap (Muc 3.1) owns the counter now.
   */
  thinkingCapContinues?: number;
  /** dot 8.5 Muc 3: the OVERRIDE prompt of the next continuation turn (A or B). */
  continuePrompt?: string;
}
