/**
 * benchmark-realset.mjs — the QS-B ranking cross-check.
 *
 * SA4E-467 (TDD §9.3.3). QS-B is the MANDATORY second measurement: the
 * ranking agreement on the production distribution — the part QS-A cannot
 * show. Its latency is NOT meaningful on a small corpus ⇒ the figures are
 * published with `notMeaningful: true` and they never decide a verdict.
 */
import { recallAt10 } from '../../../../src/modules/memory/vector/benchmark-recall.ts';
import { summariseArm } from '../../../../src/modules/memory/vector/benchmark-protocol.ts';
import { measureInterleaved } from './benchmark-protocol.mjs';

/** Measure QS-B (the ranking cross-check). */
export async function measureRealQuerySet(conn, real, options) {
  if (!real.queries || real.queries.length === 0) {
    return { kind: 'real', id: 'QS-B', count: 0, notMeaningful: true, note: 'no eligible real entry' };
  }
  const measured = await measureInterleaved(conn, real.queries, {
    model: options.model,
    efSearch: options.efSearch ?? 100,
    repetitions: options.repetitions,
    warmup: options.warmup,
  });
  const recall = recallAt10(measured.top10Exact, measured.top10Ann);
  return {
    kind: 'real',
    id: 'QS-B',
    count: real.queries.length,
    strata: real.strata,
    notMeaningful: true,
    notMeaningfulFor: 'latency',
    recallAt10: recall.mean,
    recallMin: recall.min,
    recallP5: recall.p5,
    recallP50: recall.p50,
    perQueryRecall: recall.perQuery,
    latency: {
      exact: summariseArm(measured.exactMedians),
      ann: summariseArm(measured.annMedians),
    },
  };
}
