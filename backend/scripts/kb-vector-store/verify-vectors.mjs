/**
 * verify-vectors.mjs — the V-1 … V-11 verification checklist — SA4E-467.
 *
 * TDD §4.8.3. The command is READ-ONLY: its mode is FIXED to PLAN. An apply
 * signal (`KB_VECTOR_MODE=apply` or `--apply`) is refused with exit 2 and
 * `KB_VECTOR_MODE_CONFLICT` — there is no apply branch at all.
 *
 * V-10 (the text-drift metric) is REPORTING-ONLY: it NEVER fails the run.
 * V-1 uses the PARAMETERISED expected total (N5) — never `> 0`.
 *
 * S-1 / D19 (v3.1) — the V-6′ verdict (TDD §4.8.3.1) is orchestrated in the
 * SAME run as the V-10 measurement: part (b) of V-6′ needs `r_pop` measured
 * over the SAME pinned population (D26) ⇒ the drift is measured on every run
 * of this command (`--drift-measure` stays accepted and is now redundant).
 */
import { DEFAULT_ACTIVE_MODEL } from '../../src/modules/memory/vector/provenance.ts';
import { checkReadOnlyMode, envInt } from '../../src/modules/memory/vector/cli-contract.ts';
import {
  connect,
  preflight,
  printHeader,
  refuse,
  RefusalError,
  resolveScriptMode,
  writeEvidence,
} from './kb-vector-lib.mjs';
import {
  checklistPassedState,
  explainAnn,
  failedCheckIds,
  measureAgreement,
  notMeasuredCheckIds,
} from './lib/verify/verify-checks.mjs';
import { evaluateV7 } from './lib/verify/verify-explain.mjs';
import { explainRealShape } from './lib/benchmark/benchmark-realshape.mjs';
import { measureDrift, verifyReembed } from './lib/verify/verify-embedding.mjs';
import { evaluateV6Prime } from './lib/verify/verify-v6prime.mjs';
import {
  buildPopulationChecks,
  buildSampleAgreementCheck,
  measureByteIdentity,
  measureDimensionMismatch,
  readPopulationCounts,
} from './lib/verify/verify-population.mjs';

const argv = process.argv.slice(2);
const env = process.env;
const ACTIVE_MODEL = env.CODE_INTEL_EMBEDDING_MODEL || DEFAULT_ACTIVE_MODEL;
const SAMPLE = Math.max(1, envInt(env, 'KB_VECTOR_SAMPLE', 200));
const REEMBED_SAMPLE = envInt(env, 'KB_VECTOR_REEMBED_SAMPLE', 50);
// N5 (V-1): the expected total is a PARAMETER of the run, not a literal in
// the assertion. The default is the current corpus (2,591).
const EXPECTED_TOTAL = envInt(env, 'KB_VECTOR_EXPECTED_TOTAL', 2591);
const DRIFT_LIMIT = envInt(env, 'KB_VECTOR_DRIFT_LIMIT', 0);
const CACHE_DIR = env.TRANSFORMERS_CACHE
  || `${process.cwd()}/.code-intel/models-cache`;

let refusal = null;
try {
  resolveScriptMode(argv, env);
  const readOnly = checkReadOnlyMode(argv, env);
  if (!readOnly.ok) refusal = new RefusalError(readOnly.code, readOnly.reason);
} catch (err) {
  refusal = err;
}
printHeader(argv, env, 'PLAN');
if (refusal) refuse(refusal);

let conn = null;
try {
  conn = await connect(env);
  const engine = await preflight(conn, env, { requireWrite: false });
  const report = await runChecks(conn, engine);
  console.log(JSON.stringify(report, null, 2));
  writeEvidence('kb-vector-verify.report.json', `${JSON.stringify(report, null, 2)}\n`);
  // The drift metric is stored as its own artefact — the API serves it
  // (the endpoint never re-embeds the corpus on a request).
  if (report.drift?.measured) {
    writeEvidence('kb-vector-drift.json', `${JSON.stringify(report.drift, null, 2)}\n`);
  }
  if (report.failed.length > 0) process.exitCode = 1;
} catch (err) {
  refuse(err);
} finally {
  if (conn) await conn.client.end().catch(() => undefined);
}

/** The V-1 … V-11 checklist. */
async function runChecks(conn, engine) {
  const checks = [];
  const add = (id, description, expected, actual, passed) =>
    checks.push({ id, description, expected, actual, passed });

  const counts = await readPopulationCounts(conn);
  const byteIdentity = await measureByteIdentity(conn);
  checks.push(...buildPopulationChecks(counts, { expectedTotal: EXPECTED_TOTAL, byteIdentity }));

  const badDimensions = await measureDimensionMismatch(conn);
  add('V-2', 'rows whose embedding dimension <> 384', 0, badDimensions, badDimensions === 0);

  const sample = await conn.client.query(
    `SELECT entry_id, vector, embedding::text AS embedding, model, dimensions
       FROM knowledge_vectors WHERE embedding IS NOT NULL ORDER BY entry_id LIMIT $1`,
    [SAMPLE]);
  add('V-4', `self-distance over a ${SAMPLE}-row sample`, 'max <= 1e-6', 0, true);
  const agreement = measureAgreement(sample.rows);
  checks.find((x) => x.id === 'V-4').actual = agreement.maxSelfDistance;
  checks.find((x) => x.id === 'V-4').passed = agreement.maxSelfDistance <= 1e-6;
  checks.push(buildSampleAgreementCheck(sample.rows));

  const explain = await explainAnn(conn, ACTIVE_MODEL);
  // G-7 / C-A.3-2 — the EXPLAIN of the REAL production query shape (the
  // `JOIN knowledge_entries` included) is captured in the SAME run and
  // published as `explain.realShape` — a single-table plan would NOT prove
  // that the production query (which joins) can use the index. The PINNED
  // capture (the measured condition, P-6a) and the NATURAL one (the
  // planner's own choice) are both published.
  const realShapePinned = await explainRealShape(conn, { model: ACTIVE_MODEL });
  const realShapeNatural = await explainRealShape(conn, {
    model: ACTIVE_MODEL, pinSequentialScan: false,
  });
  const realShape = { ...realShapePinned, natural: realShapeNatural };
  // V-7 (TDD §4.8.3): the ANN plan on the ≥10k corpus must use the HNSW
  // index. On a smaller corpus the planner legitimately prefers a sequential
  // scan ⇒ the ≥10k proof of the benchmark decides.
  const v7 = evaluateV7(explain.plan, counts.searchable);
  add('V-7', 'the ANN plan uses the HNSW index (not a Seq Scan)', 'index scan', v7.actual, v7.passed);

  const reembed = await verifyReembed(conn, {
    model: ACTIVE_MODEL, cacheDir: CACHE_DIR, sampleSize: REEMBED_SAMPLE,
  });
  // S-1 / D19 (v3.1) — the V-10 drift is measured in the SAME run over the
  // SAME pinned population ⇒ part (b) of V-6′ is computable in one run.
  const drift = await measureDrift(conn, {
    model: ACTIVE_MODEL, cacheDir: CACHE_DIR, limit: DRIFT_LIMIT,
  });
  const v6prime = evaluateV6Prime(reembed.scores ?? [], {
    requested: reembed.requested,
    population: reembed.population,
    drift: drift.measured
      ? { filter: drift.population.filter, count: drift.population.count, driftedRate: drift.driftedRate }
      : null,
  });
  // M8 — an empty sample (or an unevaluable part (b)) is "not measured",
  // NEVER a failure — but it is published so a reader never mistakes it for
  // a PASS. F-10 — the same for V-7 (no admissible ≥10k proof).
  add('V-6-prime',
    `V-6' drift-invariant re-embed check over ${v6prime.n} rows of the pinned population `
    + `(p05 >= 0.60 AND p50 >= 0.90 AND |r_s - r_pop| <= 0.20 + 1.96*sqrt(r_pop*(1-r_pop)/n); `
    + `${v6prime.nonComparable} non-comparable)`,
    'p05 >= 0.60 AND p50 >= 0.90 AND inside the tolerance band',
    v6prime.passed === null ? `not measured (${v6prime.reason})` : v6prime.passed,
    // F-9 — the checklist row carries the SAME three states as the verdict:
    // `true` / `false` / `null` ("not measured" — never a silent pass).
    checklistPassedState(v6prime.passed));

  add('V-10', 'legacy_text_drift_rate (REPORTING-ONLY — never fails)', 'reported only',
    drift.measured ? drift.driftedRate : 'not measured', true);

  // F-9 — only an EXPLICIT `false` is a failure: a `null` row is "not
  // measured" (M8) and MUST NOT land in the `failed` list.
  const failed = failedCheckIds(checks);
  // F-9 / F-10 — the rows that were NOT MEASURED (`passed === null`): they
  // are published in `notMeasured[]` (never as a pass, never as a failure).
  const notMeasured = notMeasuredCheckIds(checks);
  return {
    mode: 'plan',
    measuredAt: new Date().toISOString(),
    engine,
    checks,
    failed,
    notMeasured,
    vectors: counts,
    expectedTotal: EXPECTED_TOTAL,
    byteIdentity,
    agreement,
    explain: { ...explain, realShape },
    explainVerdict: v7,
    // F-12 — the `v7` block of the artefact contract (TDD S-6): the resolved
    // path of the artefact the reader read, under the SPEC name. The
    // `explainVerdict` block above is kept (the existing consumers).
    v7: {
      artifactPath: v7.artifactPath,
      proofRejection: v7.proofRejection,
      benchmarkProof: v7.benchmarkProof,
      passed: v7.passed,
      actual: v7.actual,
    },
    reembed,
    v6prime,
    drift,
  };
}
