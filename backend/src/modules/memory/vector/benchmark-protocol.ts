/**
 * The measurement protocol of the ANN benchmark — SA4E-467 (TDD §9.3, P-1…P-9).
 *
 * PURE — no I/O. The statistics (the per-query medians of P-3, the p95 over
 * the medians, the net ratio of P-4 and the bootstrap CI of P-8) live here so
 * the CLI and the unit test share ONE implementation.
 *
 * The conventions of this repository are kept:
 *   - the quantile of a SORTED series is `floor(q × n)`;
 *   - the reported numbers are rounded to 4 decimals (the latencies to 3).
 */

/** The quantile of a SORTED series — `floor(q × n)` (the repo convention). */
export function percentile(sorted: readonly number[], q: number): number {
  if (sorted.length === 0) return 0;
  const index = Math.min(sorted.length - 1, Math.max(0, Math.floor(q * sorted.length)));
  return sorted[index];
}

/** A deterministic PRNG (mulberry32) — the bootstrap must be reproducible. */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return function next(): number {
    a += 0x6D2B79F5;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** The median of a series (the repo convention: the `floor(0.5 × n)` quantile). */
export function median(values: readonly number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return percentile(sorted, 0.5);
}

/**
 * P-3 — the per-query statistic: the MEDIAN of the repetitions of one query.
 *
 * `samples[i]` holds the `R` measurements of query `i` in ONE arm.
 */
export function perQueryMedians(samples: readonly (readonly number[])[]): number[] {
  return samples.map((values) => median(values));
}

/** The published distribution of ONE arm (P-8). */
export interface ArmStats {
  readonly count: number;
  readonly p50: number;
  readonly p95: number;
  readonly p99: number;
  readonly max: number;
  readonly meanMs: number;
}

/** P-3 / P-8 — the distribution over the 200 per-query medians of one arm. */
export function summariseArm(perQueryMedian: readonly number[]): ArmStats {
  const sorted = [...perQueryMedian].sort((a, b) => a - b);
  const mean = sorted.reduce((s, v) => s + v, 0) / (sorted.length || 1);
  return {
    count: sorted.length,
    p50: percentile(sorted, 0.5),
    p95: percentile(sorted, 0.95),
    p99: percentile(sorted, 0.99),
    max: sorted[sorted.length - 1] ?? 0,
    meanMs: Number(mean.toFixed(3)),
  };
}

/** P-4 — `p95_net = p95_raw − T_overhead` (never negative). */
export function netP95(p95Raw: number, overheadMs: number): number {
  return Number(Math.max(0.1, p95Raw - overheadMs).toFixed(3));
}

/** P-4 — the raw ratio (the overhead included). */
export function rawRatio(exactP95: number, annP95: number): number {
  return Number((exactP95 / Math.max(1, annP95)).toFixed(2));
}

/** P-4 — the net ratio (the overhead subtracted from BOTH sides). */
export function netRatio(
  exactP95Raw: number,
  annP95Raw: number,
  exactOverheadMs: number,
  annOverheadMs: number,
): number {
  const exactNet = netP95(exactP95Raw, exactOverheadMs);
  const annNet = netP95(annP95Raw, annOverheadMs);
  return Number((exactNet / annNet).toFixed(2));
}

/** The bootstrap 95 % confidence interval of the ratio (P-8). */
export interface RatioConfidenceInterval {
  readonly pointEstimate: number;
  readonly lower: number;
  readonly upper: number;
  readonly resamples: number;
  readonly seed: number;
}

/** One bootstrap resample: draw `pairs` paired indexes, return the NET p95 ratio exact / ANN. */
function resampledNetRatio(
  rand: () => number, exactMedians: readonly number[], annMedians: readonly number[],
  pairs: number, [exactOverhead, annOverhead]: readonly [number, number],
): number {
  const exactSample: number[] = [];
  const annSample: number[] = [];
  for (let i = 0; i < pairs; i += 1) {
    const index = Math.floor(rand() * pairs);
    exactSample.push(exactMedians[index]);
    annSample.push(annMedians[index]);
  }
  const exactNet = netP95(percentile([...exactSample].sort((a, b) => a - b), 0.95), exactOverhead);
  const annNet = netP95(percentile([...annSample].sort((a, b) => a - b), 0.95), annOverhead);
  return exactNet / annNet;
}
/**
 * P-8 — the bootstrap 95 % CI of the NET ratio.
 *
 * The resample unit is the PAIRED per-query median (the exact median of a
 * query with the ANN median of the SAME query) ⇒ the pairing of the two arms
 * is preserved by the resampling.
 */
export function bootstrapRatioCI(
  exactMedians: readonly number[],
  annMedians: readonly number[],
  options: {
    resamples?: number;
    seed?: number;
    exactOverheadMs?: number;
    annOverheadMs?: number;
  } = {},
): RatioConfidenceInterval {
  const resamples = Math.max(1, options.resamples ?? 10000);
  const seed = options.seed ?? 20261216;
  const overheads = [options.exactOverheadMs ?? 0, options.annOverheadMs ?? 0] as const;
  const pairs = Math.min(exactMedians.length, annMedians.length);
  if (pairs === 0) {
    return { pointEstimate: 0, lower: 0, upper: 0, resamples, seed };
  }
  const rand = mulberry32(seed);
  const ratios: number[] = [];
  for (let r = 0; r < resamples; r += 1) {
    ratios.push(resampledNetRatio(rand, exactMedians, annMedians, pairs, overheads));
  }
  ratios.sort((a, b) => a - b);
  return {
    pointEstimate: Number(ratios[Math.floor(ratios.length / 2)].toFixed(2)),
    lower: Number(percentile(ratios, 0.025).toFixed(2)),
    upper: Number(percentile(ratios, 0.975).toFixed(2)),
    resamples,
    seed,
  };
}
