/**
 * benchmark-verdict.mjs — the latency verdict of the benchmark.
 *
 * SA4E-467 (TDD §9.3, P-4 / P-8). The verdict uses the NET ratio (the fixed
 * overhead subtracted from BOTH arms); the raw ratio is published next to it
 * and the original `p95Ratio` is never replaced.
 */
import {
  netRatio,
  ratio,
} from '../../../../src/modules/memory/vector/benchmark-recall.ts';
import {
  bootstrapRatioCI,
  netP95,
  rawRatio,
  summariseArm,
} from '../../../../src/modules/memory/vector/benchmark-protocol.ts';

/** The AC-A.4 threshold of the net ratio. */
export const RATIO_NET_THRESHOLD = 5;

/**
 * Publish the latency block, the ratios, the CI and the verdict.
 *
 * `measured` is the interleaved measurement of the CHOSEN `ef_search`.
 */
export function publishVerdict(measured, chosen, overhead, options) {
  const { seed, resamples } = options;
  const exactStats = summariseArm(measured.exactMedians);
  const annStats = summariseArm(measured.annMedians);

  const latency = {
    exactScan: exactStats,
    ann: { efSearch: chosen.efSearch, ...annStats },
    p95Ratio: ratio(exactStats.p95, annStats.p95),
    p95RatioNet: netRatio(
      exactStats.p95, annStats.p95, overhead.exactShape.p95Ms, overhead.annShape.p95Ms,
    ),
    p95RatioNetCommon: netRatio(
      exactStats.p95, annStats.p95, overhead.common.p95Ms, overhead.common.p95Ms,
    ),
    net: {
      exactP95Ms: exactStats.p95,
      annP95Ms: annStats.p95,
      exactOverheadP95Ms: overhead.exactShape.p95Ms,
      annOverheadP95Ms: overhead.annShape.p95Ms,
    },
  };
  latency.net.p95RatioNet = latency.p95RatioNet;
  latency.net.p95RatioNetCommon = latency.p95RatioNetCommon;

  const p95Raw = { exact: exactStats.p95, ann: annStats.p95 };
  const p95Net = {
    exact: netP95(p95Raw.exact, overhead.exactShape.p95Ms),
    ann: netP95(p95Raw.ann, overhead.annShape.p95Ms),
  };
  const ratioNet = netRatio(
    p95Raw.exact, p95Raw.ann, overhead.exactShape.p95Ms, overhead.annShape.p95Ms,
  );
  const bootstrap95CI = bootstrapRatioCI(measured.exactMedians, measured.annMedians, {
    resamples,
    seed,
    exactOverheadMs: overhead.exactShape.p95Ms,
    annOverheadMs: overhead.annShape.p95Ms,
  });

  return {
    latency,
    p95_raw: p95Raw,
    p95_net: p95Net,
    ratio_raw: rawRatio(p95Raw.exact, p95Raw.ann),
    ratio_net: ratioNet,
    bootstrap95CI,
    verdict: {
      metric: 'ratio_net',
      threshold: RATIO_NET_THRESHOLD,
      ratioNet,
      passed: ratioNet >= RATIO_NET_THRESHOLD,
      ciLowerBound: bootstrap95CI.lower,
      weakResult: bootstrap95CI.lower < RATIO_NET_THRESHOLD,
    },
  };
}

/** The trade-off table: ef_search ↔ (ratio, recall@10, recall min). */
export function publishTradeoff(sweep, exactP95) {
  return sweep.map((s) => ({
    efSearch: s.efSearch,
    recallAt10: s.recallAt10,
    recallMin: s.recallMin,
    recallP5: s.recallP5,
    annP95Ms: s.p95Ms,
    exactP95Ms: exactP95,
    p95Ratio: s.p95Ratio,
    p95RatioNet: s.p95RatioNet,
  }));
}
