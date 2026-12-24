/** SA4E-469 — recall@k and small statistics helpers (offline evaluation). */
/** Fraction of the relevant ids found in the first k ranked ids (0 when there are none). */
export function recallAtK(ranked: readonly number[], relevant: ReadonlySet<number>, k = 10): number {
  if (relevant.size === 0) return 0;
  const top = new Set(ranked.slice(0, k));
  return [...relevant].filter((id) => top.has(id)).length / relevant.size;
}
/** Arithmetic mean (0 for an empty list). */
export function mean(values: readonly number[]): number {
  return values.length === 0 ? 0 : values.reduce((a, b) => a + b, 0) / values.length;
}
/** Nearest-rank percentile p in (0,100]. */
export function percentile(values: readonly number[], p: number): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1)];
}
/** Relative change (after - before) / before; 0 when before is 0. */
export function relativeChange(before: number, after: number): number {
  return before === 0 ? 0 : (after - before) / before;
}
