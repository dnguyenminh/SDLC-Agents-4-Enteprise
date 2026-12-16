/**
 * benchmark-explain-by-ef.ts — the per-`ef_search` EXPLAIN evidence.
 *
 * SA4E-467 (TDD §9.3, P-6a / P-8a). PURE — no I/O.
 *
 * The measurement must not depend on the planner's whim ⇒ the plan is
 * published for EVERY point of the `ef_search` sweep (not only for the
 * winner), and the **server-side** ratio of each point is published next to
 * its plan.
 */

/**
 * P-8a — the SERVER-SIDE ratio (the CO-PRIMARY metric).
 *
 * `executionTimeMs(exact) / executionTimeMs(ann)` — the server-side ground
 * truth of the query cost. It is published NEXT TO the client-side ratio,
 * never instead of it: the client-side ratio is the AC's wording (the
 * observable latency, round trip + transaction overhead included), the
 * server-side ratio isolates the index itself.
 *
 * `null` when a measurement is missing (a plan without an `Execution Time`) —
 * a missing number is NEVER published as `0`.
 */
export function serverRatio(
  exactExecutionTimeMs: number | null | undefined,
  annExecutionTimeMs: number | null | undefined,
): number | null {
  if (exactExecutionTimeMs === null || exactExecutionTimeMs === undefined) return null;
  if (annExecutionTimeMs === null || annExecutionTimeMs === undefined) return null;
  if (exactExecutionTimeMs <= 0 || annExecutionTimeMs <= 0) return null;
  return Number((exactExecutionTimeMs / annExecutionTimeMs).toFixed(2));
}

/** One EXPLAIN of the ANN arm (the measured evidence of one swept `ef`). */
export interface AnnExplainEntry {
  readonly efSearch: number;
  readonly plan: string;
  readonly executionTimeMs: number | null;
  readonly usesIndex: boolean;
  readonly usesSeqScan: boolean;
}

/** The published per-`ef_search` evidence (P-6a / P-8a). */
export interface ExplainByEfEntry extends AnnExplainEntry {
  /** The server-side ratio of this `ef` (the exact arm vs this ANN arm). */
  readonly ratioServer: number | null;
}

/**
 * P-6a / P-8a — the published `explainByEf[]`.
 *
 * ONE entry per swept `ef_search` — the plan of a measurement must never
 * depend on the planner's whim, so the plan is published for EVERY point of
 * the sweep (not only for the winner). The server-side ratio of each point is
 * published next to its plan.
 */
export function buildExplainByEf(
  arms: readonly AnnExplainEntry[],
  exactExecutionTimeMs: number | null,
): ExplainByEfEntry[] {
  return arms.map((arm) => ({
    ...arm,
    ratioServer: serverRatio(exactExecutionTimeMs, arm.executionTimeMs),
  }));
}
