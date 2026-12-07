/**
 * SA4E-445 vòng 2 (BUG 2) — the JOIN STRATEGY of a blocking parallel spawn.
 *
 * `joinStrategy` is a CONTRACT of `peer_spawn_parallel`:
 *   - 'allSettled' (the DEFAULT) keeps the results of the workers that lived
 *     — a rejected worker travels WITH the list (its status is 'rejected');
 *   - 'all' turns ANY rejected worker into the PEER_003 error envelope
 *     (`joinAllResult`), which still carries the results at
 *     `details.error.details.results`.
 *
 * The default matters: the delegation path asks for 'allSettled' because ONE
 * dead worker must NOT erase the findings of the live ones (the measured bug:
 * 8/8 scopes were classified 'dead' although 7/8 workers had stopped well).
 */
import { joinAllResult, summarize } from './spawn-parallel-results.js';
import { textResult } from './tool-results.js';
import type { ParallelWorkerResult } from './types.js';

/** The join strategies of a parallel spawn. */
export type JoinStrategy = 'allSettled' | 'all';

/** Resolve the requested strategy (ONLY 'all' joins strictly; default 'allSettled'). */
export function resolveJoinStrategy(value: unknown): JoinStrategy {
  return value === 'all' ? 'all' : 'allSettled';
}

/** Join the results of a finished parallel spawn (per the strategy). */
export function joinResults(strategy: JoinStrategy, results: ParallelWorkerResult[]): unknown {
  if (strategy === 'all') {
    const joined = joinAllResult(results);
    if (joined) return joined;
  }
  return textResult({ summary: summarize(results), results });
}
