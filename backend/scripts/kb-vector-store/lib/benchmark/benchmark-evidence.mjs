/**
 * benchmark-evidence.mjs — the plan evidence of the benchmark run.
 *
 * SA4E-467 (TDD §9.3, P-5 / P-6a / P-8a, §15.1a C-A.3-2). The capture is
 * ONE place so the artefact can never carry a plan of a different run:
 *
 *   - `explain.ann` / `explain.exact` — the M4 schema of both arms
 *     (`usesIndex` / `usesSeqScan` + the server-side `executionTimeMs`);
 *   - `explain.realShape` — the EXPLAIN of the REAL production query (the
 *     `JOIN knowledge_entries` included — C-A.3-2);
 *   - `explainByEf[]` — one entry per swept `ef_search` (P-6a): the plan of
 *     EVERY point of the sweep + its server-side ratio (P-8a).
 */
import { buildExplainByEf } from '../../../../src/modules/memory/vector/benchmark-explain-by-ef.ts';
import { explainArm } from './benchmark-explain.mjs';
import { explainRealShape } from './benchmark-realshape.mjs';

/**
 * Capture the plan evidence of one run.
 *
 * The ANN arm is pinned (`enable_seqscan = off`) exactly like the measured
 * queries ⇒ the published plan IS the plan of the measurement.
 */
export async function captureExplainEvidence(conn, options) {
  const { model, efSweep, chosenEf } = options;
  const ann = await explainArm(conn, { arm: 'ann', model, efSearch: chosenEf });
  const exact = await explainArm(conn, { arm: 'exact', model });
  // The real production shape — captured twice: the PINNED plan (the measured
  // condition, P-6a) and the NATURAL plan (the planner's own choice — the
  // informative one). Both carry the `JOIN knowledge_entries` (C-A.3-2).
  const realShapePinned = await explainRealShape(conn, { model, efSearch: chosenEf });
  const realShapeNatural = await explainRealShape(conn, {
    model, efSearch: chosenEf, pinSequentialScan: false,
  });
  const realShape = { ...realShapePinned, natural: realShapeNatural };

  const arms = [];
  for (const ef of efSweep) {
    const arm = ef === chosenEf ? ann : await explainArm(conn, { arm: 'ann', model, efSearch: ef });
    arms.push({
      efSearch: ef,
      plan: arm.plan,
      executionTimeMs: arm.executionTimeMs,
      usesIndex: arm.usesIndex,
      usesSeqScan: arm.usesSeqScan,
    });
  }

  return {
    explain: { ann, exact, realShape },
    explainByEf: buildExplainByEf(arms, exact.executionTimeMs),
    ann,
    exact,
  };
}
