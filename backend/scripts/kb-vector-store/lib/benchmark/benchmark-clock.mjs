/**
 * benchmark-clock.mjs — the sub-millisecond client clock of the benchmark.
 *
 * SA4E-467 (TDD §9.3.1, P-4a / G-4). `Date.now()` has a 1 ms quantum: when
 * the p95 of the ANN arm is 5 – 8 ms, a 1 ms quantisation is 12 – 20 % of the
 * measured value and it lands DIRECTLY on the p95 ratio (the numerator and
 * the denominator are quantised independently) ⇒ the ratio is dominated by the
 * clock, not by the index.
 *
 * ⇒ the harness MUST time with `performance.now()` (a fractional-millisecond
 * clock) and MUST publish the measured `clockResolutionMs` next to the
 * numbers ⇒ a reader can see which clock produced the ratio.
 */

/** The client clock of the benchmark (never `Date.now()` — P-4a). */
export function nowMs(): number {
  return performance.now();
}

/**
 * The measured resolution of the client clock (milliseconds).
 *
 * The smallest non-zero delta between two consecutive reads — the quantum the
 * published numbers are quantised to. The value is published next to the
 * ratios so that a reader can judge the precision of the measurement.
 */
export function measureClockResolutionMs(samples = 2000): number {
  let smallest = Number.POSITIVE_INFINITY;
  for (let i = 0; i < samples; i += 1) {
    const first = nowMs();
    let second = nowMs();
    while (second === first) second = nowMs();
    const delta = second - first;
    if (delta > 0 && delta < smallest) smallest = delta;
  }
  if (!Number.isFinite(smallest)) return 0;
  return Number(smallest.toFixed(6));
}
