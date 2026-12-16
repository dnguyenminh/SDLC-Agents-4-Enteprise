/**
 * verify-vectors.mjs — the V-1 … V-11 verification checklist — SA4E-467.
 *
 * TDD §4.8.3. The command is READ-ONLY: its mode is FIXED to PLAN. An apply
 * signal (`KB_VECTOR_MODE=apply` or `--apply`) is refused with exit 2 and
 * `KB_VECTOR_MODE_CONFLICT` — there is no apply branch at all.
 *
 * V-10 (the text-drift metric) is REPORTING-ONLY: it NEVER fails the run.
 * V-1 uses the PARAMETERISED expected total (N5) — never `> 0`.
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
import { explainAnn, measureAgreement } from './lib/verify/verify-checks.mjs';
import { evaluateV7 } from './lib/verify/verify-explain.mjs';
import { explainRealShape } from './lib/benchmark/benchmark-realshape.mjs';
import { measureDrift, verifyReembed } from './lib/verify/verify-embedding.mjs';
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
const DRIFT_MEASURE = (env.KB_VECTOR_DRIFT_MEASURE ?? '') === '1' || argv.includes('--drift-measure');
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
  // The description carries the distribution (the count below the threshold)
  // so the report line explains itself: a text drift (a minority of the rows)
  // is not a model mismatch (all of them) — V-10 measures the same thing over
  // the whole population (REPORTING-ONLY, §4.6.1b).
  add('V-6', `re-embed check over ${reembed.sampled} ONNX rows (cosine >= 0.95 for every row; `
    + `${reembed.belowThreshold ?? 0} below the threshold)`, 'min >= 0.95',
    reembed.min, reembed.min >= 0.95);

  const drift = DRIFT_MEASURE
    ? await measureDrift(conn, { model: ACTIVE_MODEL, cacheDir: CACHE_DIR, limit: DRIFT_LIMIT })
    : { measured: false };
  add('V-10', 'legacy_text_drift_rate (REPORTING-ONLY — never fails)', 'reported only',
    drift.measured ? drift.driftedRate : 'not measured', true);

  const failed = checks.filter((x) => !x.passed).map((x) => x.id);
  return {
    mode: 'plan',
    measuredAt: new Date().toISOString(),
    engine,
    checks,
    failed,
    vectors: counts,
    expectedTotal: EXPECTED_TOTAL,
    byteIdentity,
    agreement,
    explain: { ...explain, realShape },
    explainVerdict: v7,
    reembed,
    drift,
  };
}
