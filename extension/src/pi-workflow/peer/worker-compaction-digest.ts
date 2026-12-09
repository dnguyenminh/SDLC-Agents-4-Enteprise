/**
 * SA4E-445 PHẦN 9 (CC4) — the DIGEST orchestrator (LLM first, heuristic second).
 *
 * The fail-open chain of the compaction digest:
 *
 *   1. the LLM digest (the primary source — RUN-LOG #43/#44);
 *   2. the deterministic heuristic (the fail-open path);
 *   3. an empty digest (`(none yet)` — honest emptiness, never a fabrication).
 *
 * The digest is CACHED on the worker loop state: the SAME trip must not pay
 * for two LLM calls (the block is published once, the prompt is injected
 * once, and the two share the same digest).
 */
import { heuristicSummary } from './worker-compaction-heuristic.js';
import {
  summarizeWithLlm, type CompactionLlm, type DigestInput, type FoldReporter,
} from './worker-compaction-llm.js';
import { enqueueCompaction } from './worker-compaction-llm-queue.js';
import { emptySummary, type CompactionSummary } from './models/compaction-summary.js';

/** The worker-loop state fields the digest cache needs. */
export interface DigestCache {
  /** The digest of the CURRENT trip (undefined until it is computed). */
  compactionSummary?: CompactionSummary;
  /** The trip the cached digest belongs to. */
  compactionSummaryTrip?: number;
  /**
   * SA4E-445 Vòng 6.2 (HM2): the number of LLM calls the compaction made
   * (the rolling-fold calls + the digest call). It is the EVIDENCE of the
   * latency budget — the SM measures it on the live run.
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
   * (the ratio guard rejected the reply, or the LLM errored ⇒ the heuristic
   * took over). It is 0/1 per trip and it ADDS UP over the session.
   */
  compactionFoldFailed?: number;
  /**
   * SA4E-445 Vòng 6.2 (HM4): the number of digests the LLM REALLY wrote
   * (`source === 'llm'`). It closes the blind spot of the metrics: without it
   * a heuristic digest looked exactly like a model-written one.
   */
  digestLlmSucceeded?: number;
  /**
   * SA4E-445 Vòng 6.2 (HM4): the number of digests that fell back to the
   * heuristic (or to the empty digest) — `source !== 'llm'`.
   */
  digestFallbackCount?: number;
}

/**
 * Build the digest of ONE worker context.
 *
 * @param llm - The fail-open LLM of the worker session (undefined → heuristic).
 * @param input - The thinking + the task + the files the worker read.
 * @param onFold - The OPTIONAL reporter of the rolling-fold outcome.
 * @returns The digest — never throws, never rejects.
 */
export async function buildCompactionDigest(
  llm: CompactionLlm | undefined, input: DigestInput, onFold?: FoldReporter,
): Promise<CompactionSummary> {
  const fromLlm = await summarizeWithLlm(llm, input, onFold);
  if (fromLlm) return fromLlm;
  return heuristicSummary(input.thinking ?? '');
}

/** The counting proxy of the LLM (every compaction call is counted). */
function countingLlm(llm: CompactionLlm, onCall: () => void): CompactionLlm {
  return {
    chat: async (messages, options) => {
      onCall();
      return llm.chat(messages, options);
    },
  };
}

/** The counters of ONE trip (the budget + the fold outcome). */
interface TripCounters {
  calls: number;
  passes: number;
  failed: number;
}

/**
 * Build the digest INSIDE the FIFO queue (the fail-open catch lives here).
 *
 * SA4E-445 Vòng 6.2 (HM4): the whole compaction (the fold + the digest) is
 * serialized ⇒ two workers never fire a 4–5K-token prompt at the same local
 * model (the contention made 6 of the 10 workers time out).
 */
async function queuedDigest(
  counted: CompactionLlm | undefined, input: DigestInput, counters: TripCounters,
): Promise<CompactionSummary> {
  try {
    return await enqueueCompaction(() => buildCompactionDigest(
      counted, input, (p, f) => { counters.passes = p; counters.failed = f ? 1 : 0; },
    ));
  } catch {
    counters.failed = 1;
    return heuristicSummary(input.thinking ?? '');
  }
}

/** Add the counters of ONE trip to the state (the budget + the digest source). */
function countTrip(state: DigestCache, digest: CompactionSummary, counters: TripCounters, ms: number): void {
  state.compactionLlmCalls = (state.compactionLlmCalls ?? 0) + counters.calls;
  state.totalCompactionMs = (state.totalCompactionMs ?? 0) + ms;
  state.compactionFoldPasses = (state.compactionFoldPasses ?? 0) + counters.passes;
  state.compactionFoldFailed = (state.compactionFoldFailed ?? 0) + counters.failed;
  state.digestLlmSucceeded = (state.digestLlmSucceeded ?? 0) + (digest.source === 'llm' ? 1 : 0);
  state.digestFallbackCount = (state.digestFallbackCount ?? 0) + (digest.source === 'llm' ? 0 : 1);
}

/**
 * Build the digest of ONE trip and COUNT the compaction calls (the budget).
 *
 * SA4E-445 Vòng 6.2 (HM2): the counters are written on the worker-loop
 * state ⇒ the live run can prove that the compaction stayed inside its
 * latency budget (`compactionLlmCalls` + `totalCompactionMs`).
 *
 * SA4E-445 Vòng 6.2 (bổ sung): the ROLLING-FOLD passes are counted too
 * (`compactionFoldPasses`) — the passes were swallowed by `summarizeWithLlm`
 * and the number of fold rounds could not be measured at all.
 *
 * SA4E-445 Vòng 6.2 (TA fix F9): the trips whose fold FAILED are counted
 * too (`compactionFoldFailed`) — a rejected fold (the ratio guard) means the
 * worker carried the HEURISTIC digest, not the model-written one ⇒ the live
 * run must be able to SEE it.
 *
 * SA4E-445 Vòng 6.2 (HM4): the SOURCE of the digest is counted too
 * (`digestLlmSucceeded` / `digestFallbackCount`) — the LLM digest vs the
 * heuristic was a BLIND SPOT of the metrics.
 */
export async function buildCountedDigest(
  llm: CompactionLlm | undefined, input: DigestInput, state: DigestCache,
): Promise<CompactionSummary> {
  const started = Date.now();
  const counters: TripCounters = { calls: 0, passes: 0, failed: 0 };
  const counted = llm ? countingLlm(llm, () => { counters.calls += 1; }) : undefined;
  const digest = await queuedDigest(counted, input, counters);
  countTrip(state, digest, counters, Date.now() - started);
  return digest;
}

/**
 * The cached digest of a trip (computed once, reused by the block + the prompt).
 *
 * @returns The digest, or `undefined` when the trip has none yet.
 */
export function cachedDigest(state: DigestCache, trip: number): CompactionSummary | undefined {
  if (state.compactionSummaryTrip !== trip) return undefined;
  return state.compactionSummary;
}

/** Store the digest of a trip in the state cache. */
export function cacheDigest(state: DigestCache, trip: number, digest: CompactionSummary): void {
  state.compactionSummary = digest;
  state.compactionSummaryTrip = trip;
}

/** The empty digest (the honest "nothing to say" answer). */
export { emptySummary };
