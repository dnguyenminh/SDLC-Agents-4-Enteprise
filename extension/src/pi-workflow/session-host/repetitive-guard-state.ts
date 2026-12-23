/**
 * SA4E-445 — the mutable STATE of the repetitive tool-call guard.
 *
 * (Split out of repetitive-tool-call-guard.ts — one concern per file and
 * ≤ 20 lines per function.)
 */
import type { EmptySearchRecord } from './repetitive-tool-call-detector.js';
import type { FailureClassTracker } from './failure-class-tracker.js';
import { pathKey } from '../peer/worker-path-key.js';

/** The mutable state of ONE guard. */
export interface GuardState {
  /** Consecutive failures with the IDENTICAL `(tool,args)` key. */
  consecutive: number;
  /** Consecutive successful calls. */
  consecutiveSuccesses: number;
  /** The key of the last failed call. */
  lastFailedKey: string | null;
  /** How often each `(tool,args)` key failed. */
  failedCounts: Map<string, number>;
  /** Consecutive failures of the SAME tool (any args). */
  consecutiveFailures: number;
  /** The tool of the last failure. */
  lastFailedTool: string | null;
  /** How often each tool failed. */
  toolFailCounts: Map<string, number>;
  /** The last 10 call keys (the ping-pong detector). */
  history: string[];
  /** The recent empty searches. */
  emptySearches: EmptySearchRecord[];
  /** The calls that started but did not end yet (by tool call id). */
  pendingCalls: Map<string, { toolName: string; args: unknown }>;
  /** How many tool calls the current batch made. */
  totalToolCallsInTurn: number;
  /** The guard already tripped. */
  tripped: boolean;
  /** The message of the trip (it reaches the model). */
  tripMessage?: string;
  /** The trip was a doom loop (a HARD STOP — a new batch does not re-arm it). */
  doomLoop: boolean;
  /** The trip came from the batch budget / the token headroom (re-armable). */
  batchBudgetReached: boolean;
  /** The tokens used by the turn. */
  usedTokens: number;
  /** SA4E-445 JJ2 — live context tokens from message_end, calibrated against actual usage after evictions. */
  liveContextTokens: number;
  /**
   * SA4E-445 PHẦN 11 (EE7) — the streamed chars that are not yet a WHOLE token.
   *
   * The prose + the thinking arrive in tiny chunks (1–15 chars). Rounding
   * every chunk up (`ceil(len / 4)`) inflated the counter by ~1.6× — a
   * 5-char chunk became 2 tokens instead of 1.25 — so the 70% brake fired
   * far too early on a thinking model.
   */
  pendingTextChars: number;
  /**
   * SA4E-445 FIX — the tokens the turn STARTED with (the counter the previous
   * turn of the same worker loop ended at). `usedTokens - initialTokens` is
   * the usage of THIS turn alone; the worker loop carries the absolute
   * counter into the next turn instead of resetting the 70% budget.
   */
  initialTokens: number;
  /**
   * SA4E-445 FIX — how often each EXACT read range was read
   * (`file:start-end` → count). The evidence ledger DEDUPES identical ranges
   * (its id hashes the tool + args), so the repeat count needs its own map.
   */
  readCounts: Map<string, number>;
  /**
   * SA4E-445 Vòng 6 (Trụ cột 2) — how often each FILE was re-read with a
   * COVERED (subset) range (`file` → count). The identical-range counter
   * (`readCounts`) cannot see that loop: the ranges differ every time
   * (1-88, then 88-88, then 50-60 …) but they all point at lines the worker
   * ALREADY holds.
   *
   * FALLBACK ONLY: the production counter is SESSION-SCOPED
   * (`repetitive-guard-covered-tracker.ts`) — the guard is re-created every
   * turn, so this per-turn map would forget the previous turns. It is kept
   * for the direct callers that have NO session id.
   */
  coveredReadCounts: Map<string, number>;
  /**
   * SA4E-454 dot 8.6 Muc 3 — the sequence of the assistant turn (+1 per
   * assistant `message_end`). Every tool end inside ONE assistant turn shares
   * the same value, so a batch of PARALLEL blocked calls is recognisable.
   */
  assistantTurnSeq: number;
  /**
   * SA4E-454 dot 8.6 Muc 3 — per tool: the assistant turn whose POLICY denial
   * was already counted. Parallel gate-blocked calls in the same turn count
   * ONCE (the coordinator died from 3 parallel `read_code_block` denials
   * counted as 3 failures in 1 ms); retries across turns still count.
   */
  lastPolicyFailTurnByTool: Map<string, number>;
  /**
   * SA4E-445 fix #2 — how often each CANONICALIZED tool call signature was
   * seen (regardless of success/failure). Tracks repeated calls with identical
   * arguments (e.g., `python -c` denied 3×). Key format: `toolName|serializedArgs`.
   * Used by `nudgeText` to redirect the model to use cached results instead
   * of retrying the same denied call.
   */
  repeatedToolCallSigs: Map<string, number>;
}

/** Create the state of one guard. */
export function createGuardState(initialTokens: number): GuardState {
  const start = Math.max(0, initialTokens);
  return {
    consecutive: 0, consecutiveSuccesses: 0, lastFailedKey: null, failedCounts: new Map(),
    consecutiveFailures: 0, lastFailedTool: null, toolFailCounts: new Map(),
    history: [], emptySearches: [], pendingCalls: new Map(), totalToolCallsInTurn: 0,
    tripped: false, tripMessage: undefined, doomLoop: false, batchBudgetReached: false,
    usedTokens: start,
    initialTokens: start,
    pendingTextChars: 0,
    liveContextTokens: 0,
    readCounts: new Map(),
    coveredReadCounts: new Map(),
    assistantTurnSeq: 0,
    lastPolicyFailTurnByTool: new Map(),
    repeatedToolCallSigs: new Map(),
  };
}

/**
 * SA4E-445 JJ2/R5 — the tokens the context gauge + the 70% headroom brake measure.
 *
 * The calibrated LIVE context (from `message_end` usage) when the provider
 * reported one; otherwise the cumulative turn counter (fail-open for providers
 * that never report usage). NEVER used for the turn delta —
 * `getTurnUsedTokens()` keeps reading `usedTokens - initialTokens` (M2).
 */
export function liveContextTokensOf(state: GuardState): number {
  return state.liveContextTokens > 0 ? state.liveContextTokens : state.usedTokens;
}

/** Clears every failure/ping-pong streak (used after a productive write/edit). */
export function resetFailureStreaks(state: GuardState, classTracker: FailureClassTracker): void {
  state.failedCounts.clear();
  state.toolFailCounts.clear();
  state.history.length = 0;
  state.emptySearches.length = 0;
  state.lastFailedKey = null;
  state.consecutive = 0;
  state.lastFailedTool = null;
  state.consecutiveFailures = 0;
  classTracker.reset();
}

/**
 * SA4E-445 Vòng 6 (Trụ cột 2) — count ONE covered (subset) re-read of a file.
 *
 * THE COUNTER IS PER FILE (not per range): the loop spans many different
 * ranges (1-88, then 88-88, then 50-60 …) but they all point at lines the
 * worker ALREADY holds, so the identical-range counter (`readCounts`) cannot
 * see it. The identical counter keeps its own map — the two loops are
 * different shapes and must not share a count.
 *
 * THE LIVE FALSE POSITIVE (the workers died at Turn 2): a worker that read
 * 1-88 of an 88-line file and then asked for 88-160 (the tool clamps it to
 * 88-88) was aborted on the FIRST call, before it could analyse the file.
 * ONE covered read is a worker CONTINUING, not a worker looping.
 *
 * The counter lives in the guard state — it is the FALLBACK for the direct
 * callers that have NO session id. The production path counts in the
 * SESSION-SCOPED tracker (`repetitive-guard-covered-tracker.ts`).
 *
 * @returns the number of covered/subset reads of that file so far.
 */
export function countCoveredRead(state: GuardState, filePath: string): number {
  const counts = state.coveredReadCounts ?? (state.coveredReadCounts = new Map());
  const key = pathKey(filePath);
  const seen = (counts.get(key) ?? 0) + 1;
  counts.set(key, seen);
  return seen;
}
