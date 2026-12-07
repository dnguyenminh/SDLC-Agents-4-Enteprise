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
import { summarizeWithLlm, type CompactionLlm, type DigestInput } from './worker-compaction-llm.js';
import { emptySummary, type CompactionSummary } from './models/compaction-summary.js';

/** The worker-loop state fields the digest cache needs. */
export interface DigestCache {
  /** The digest of the CURRENT trip (undefined until it is computed). */
  compactionSummary?: CompactionSummary;
  /** The trip the cached digest belongs to. */
  compactionSummaryTrip?: number;
}

/**
 * Build the digest of ONE worker context.
 *
 * @param llm - The fail-open LLM of the worker session (undefined → heuristic).
 * @param input - The thinking + the task + the files the worker read.
 * @returns The digest — never throws, never rejects.
 */
export async function buildCompactionDigest(
  llm: CompactionLlm | undefined, input: DigestInput,
): Promise<CompactionSummary> {
  const fromLlm = await summarizeWithLlm(llm, input);
  if (fromLlm) return fromLlm;
  return heuristicSummary(input.thinking ?? '');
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
