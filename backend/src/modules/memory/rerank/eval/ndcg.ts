/** SA4E-469 — NDCG@k with binary relevance (offline evaluation). */
/** Discounted gain of a binary-relevance ranking. */
function dcg(ranked: readonly number[], relevant: ReadonlySet<number>, k: number): number {
  let sum = 0;
  ranked.slice(0, k).forEach((id, i) => { if (relevant.has(id)) sum += 1 / Math.log2(i + 2); });
  return sum;
}
/**
 * NDCG@k: DCG of the ranking divided by the DCG of the ideal ranking (all relevant first).
 * @returns a value in [0,1]; 0 when there are no relevant ids.
 */
export function ndcgAtK(ranked: readonly number[], relevant: ReadonlySet<number>, k = 10): number {
  const ideal = dcg([...relevant], relevant, k);
  return ideal === 0 ? 0 : dcg(ranked, relevant, k) / ideal;
}
