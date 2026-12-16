/**
 * benchmark-artefact.mjs — the body + the report of the ANN benchmark.
 *
 * SA4E-467 (TDD §9.3, N4). The artefact IS the evidence: it carries the
 * protocol declaration (P-1 … P-9), the cached ground truth, the per-query
 * recall, the two query sets, the plan of BOTH arms, the raw + net ratios and
 * the bootstrap CI.
 */
import {
  publishRecall,
  publishSweep,
  recallAt10,
} from '../../../../src/modules/memory/vector/benchmark-recall.ts';
import { summariseArm } from '../../../../src/modules/memory/vector/benchmark-protocol.ts';
import { loadOnnxEmbedder } from '../kb-vector-onnx.mjs';
import { rebuildIndex, seedCorpus } from './benchmark-corpus.mjs';
import { measureClockResolutionMs, nowMs } from './benchmark-clock.mjs';
import { captureExplainEvidence } from './benchmark-evidence.mjs';
import { buildLimits, buildProvisional } from './benchmark-limits.mjs';
import { measureInterleaved } from './benchmark-protocol.mjs';
import {
  buildRealQueries,
  buildSyntheticQueries,
  declareQuerySets,
} from './benchmark-queriesets.mjs';
import { measureRealQuerySet } from './benchmark-realset.mjs';
import {
  cleanupSeed,
  countCorpus,
  describeCorpus,
  measureGates,
  measureOverhead,
  measureProvenanceBreakdown,
} from './benchmark-scan.mjs';
import { publishTradeoff, publishVerdict } from './benchmark-verdict.mjs';

/** The benchmark body. */
export async function runBenchmark(conn, engine, options) {
  const {
    mode, runId, runLabel, model, corpusSize, queryCount, seed,
    efSweep, keepSeed, cacheDir, startedAt, interim, repetitions, warmup,
    bootstrapResamples,
  } = options;

  const artefact = {
    mode: mode === 'APPLY' ? 'apply' : 'plan',
    runId,
    runLabel: runLabel ?? null,
    seed,
    model,
    backendKind: 'onnx',
    measuredAt: new Date().toISOString(),
    engine,
    gates: {},
    corpus: {},
    latency: {},
    recall: {},
    explain: null,
    indexBuildMs: null,
    // P-4a (G-4) — the measured resolution of the client clock, published
    // next to the numbers (the reader must know the quantum of the timer).
    clockResolutionMs: measureClockResolutionMs(),
  };

  artefact.gates = await measureGates(conn);

  if (mode === 'APPLY') {
    artefact.corpus = await seedCorpus(conn, {
      corpusSize, seed, model, runId, cacheDir,
    });
    artefact.indexBuildMs = await rebuildIndex(conn);
    artefact.gates = await measureGates(conn);
  } else {
    artefact.corpus = await describeCorpus(conn);
  }
  artefact.corpus.corpusRows = await countCorpus(conn);
  artefact.breakdown = { provenanceSource: await measureProvenanceBreakdown(conn) };

  const embedder = await loadOnnxEmbedder({
    modelId: model, cacheDir, loggerName: 'kb-vector-benchmark', assertOnnx: true,
  });
  const syntheticQueries = await buildSyntheticQueries(embedder, { queryCount, seed });
  const real = await buildRealQueries(conn, embedder, { queryCount, seed, runId });
  artefact.queries = syntheticQueries.length;
  artefact.querySets = declareQuerySets({
    syntheticCount: syntheticQueries.length,
    realCount: real.sampled,
    seed,
  });

  const overhead = await measureOverhead(conn, syntheticQueries.length, 100);
  artefact.overhead = overhead;

  const points = [];
  const measurements = new Map();
  for (const ef of efSweep) {
    const measured = await measureInterleaved(conn, syntheticQueries, {
      model, efSearch: ef, repetitions, warmup,
    });
    measurements.set(ef, measured);
    points.push({
      efSearch: ef,
      recall: recallAt10(measured.top10Exact, measured.top10Ann),
      latency: summariseArm(measured.annMedians),
    });
  }
  const chosen = points.find((p) => p.recall.mean >= 0.95 && p.recall.min >= 0.8) ?? points[0];
  const measured = measurements.get(chosen.efSearch);
  const exactStats = summariseArm(measured.exactMedians);
  artefact.latency.exactScan = exactStats;

  artefact.recall.sweep = publishSweep(points, exactStats.p95, {
    exactP95Ms: overhead.exactShape.p95Ms,
    annP95Ms: overhead.annShape.p95Ms,
  });
  Object.assign(artefact.recall, publishRecall(chosen));

  // The cached ground truth + the per-query recall of the CHOSEN ef_search.
  artefact.top10_exact = measured.top10Exact;
  artefact.perQueryRecall = chosen.recall.perQuery;
  artefact.perQueryRecallStats = {
    count: chosen.recall.perQuery.length,
    min: chosen.recall.min,
    p5: chosen.recall.p5,
    p50: chosen.recall.p50,
    mean: chosen.recall.mean,
  };

  // P-5 / P-7 / P-6a — the plan of BOTH arms (the exact arm MUST show a Seq
  // Scan) + the plan of EVERY swept `ef_search` (P-6a) + the EXPLAIN of the
  // REAL production shape (the JOIN included — C-A.3-2).
  // The capture happens BEFORE the verdict: the server-side ratio (P-8a) is
  // a co-primary metric of the verdict ⇒ the verdict needs the evidence.
  const evidence = await captureExplainEvidence(conn, { model, efSweep, chosenEf: chosen.efSearch });
  artefact.explain = evidence.explain;
  artefact.explainByEf = evidence.explainByEf;

  const verdict = publishVerdict(measured, chosen, overhead, {
    seed,
    resamples: bootstrapResamples,
    server: { exactMs: evidence.exact.executionTimeMs, annMs: evidence.ann.executionTimeMs },
  });
  Object.assign(artefact, verdict);

  // P-1 … P-9 — the protocol declaration of the run.
  artefact.protocol = {
    p1_interleaved: 'exact -> ANN -> exact -> ANN, per query, per repetition',
    p2_warmupQueries: warmup,
    p3_repetitions: repetitions,
    p3_perQueryStatistic: 'median of the repetitions',
    p3_corpusStatistic: 'p95 over the per-query medians',
    p4_overhead: 'measured separately per arm shape (BEGIN + SET LOCAL + COMMIT)',
    p4_verdictMetric: 'ratio_net',
    p4a_clientClock: `performance.now() (clockResolutionMs = ${artefact.clockResolutionMs})`,
    p5_serverSideCrossCheck: 'EXPLAIN (ANALYZE, FORMAT JSON) of both arms',
    p6_oneConnectionOneShape: true,
    p6a_annPlanPinned: 'SET LOCAL enable_seqscan = off — the plan is published per swept ef_search (explainByEf[])',
    p7_exactArmForcesSeqScan: 'SET LOCAL enable_indexscan = off + enable_bitmapscan = off',
    p8_confidenceInterval: `bootstrap ${verdict.bootstrap95CI.resamples} resamples of the paired per-query medians`,
    p8a_serverSideRatio: 'ratio_server = executionTimeMs(exact) / executionTimeMs(ann) — a CO-PRIMARY metric',
    p9_officialRun: 'after the re-embed (the pre-re-embed run is provisional at best)',
  };

  artefact.tradeoff = publishTradeoff(artefact.recall.sweep, exactStats.p95);

  artefact.gates.passed = artefact.gates.g1 && artefact.gates.g2 && artefact.gates.g3;
  artefact.staleRows = artefact.gates.staleRows;
  Object.assign(artefact, buildProvisional({ interim, staleRows: artefact.staleRows }));
  // The verdict block carries the provisional flag too — a reader of
  // `verdict.passed = false` must see that the run is NOT the AC-A.4 sign-off.
  artefact.verdict.provisional = artefact.provisional === true;
  if (artefact.provisional) {
    artefact.verdict.notEvidenceOf = 'AC-A.4 / AC-A.5';
    artefact.verdict.note =
      'an interim run on a stale corpus — the verdict is engineering data, never the AC-A.4 / AC-A.5 sign-off';
  }
  artefact.limits = buildLimits({
    corpusRows: artefact.corpus.corpusRows,
    corpusIsSynthetic: mode === 'APPLY',
    interim: artefact.interim === true,
    staleRows: artefact.staleRows,
  });
  artefact.durationMs = nowMs() - startedAt;
  artefact.realQuerySet = await measureRealQuerySet(conn, real, {
    model, repetitions, warmup, efSearch: chosen.efSearch,
  });
  // G-3 — the corpus contract: `seededRows` (how many rows THIS run seeded)
  // and `cleanedUp` (whether this run left a seeded residue behind). A PLAN
  // run seeds nothing ⇒ nothing to clean ⇒ `cleanedUp: true`.
  artefact.corpus.cleanedUp = true;
  if (mode === 'APPLY' && !keepSeed) {
    artefact.cleanup = await cleanupSeed(conn, runId);
    artefact.corpus.cleanedUp = true;
  } else if (mode === 'APPLY') {
    artefact.corpus.cleanedUp = false;
  }
  return artefact;
}
