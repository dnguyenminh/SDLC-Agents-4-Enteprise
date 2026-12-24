/**
 * benchmark-ann.mjs — the ANN benchmark of the KB vector store — SA4E-467.
 *
 * TDD §9.3 (AC-A.4 / AC-A.5). Two forms:
 *   `kb:vector:benchmark:plan`  — READ-ONLY, measures the existing corpus.
 *                                  The mode is FIXED to PLAN.
 *   `kb:vector:benchmark:apply` — SEEDS the 12,000-row real-ONNX corpus and
 *                                  then measures. It is a WRITE ⇒ the three
 *                                  simultaneous conditions of §4.8.2.1 apply.
 *
 * B3 (N4): G-1 is `COUNT(*) WHERE needs_reindex = true = 0`. A stale corpus
 * REFUSES the run (`KB_VECTOR_BENCH_STALE_CORPUS`, ZERO writes) unless
 * `KB_VECTOR_BENCH_INTERIM=1` — an interim run is a PROVISIONAL engineering
 * measurement, never the evidence of AC-A.4 / AC-A.5.
 *
 * The synthetic corpus is generated with the REAL ONNX backend over realistic
 * text (never random noise, never the hash backend — gate G-4).
 *
 * The measurement body lives in `lib/benchmark/**` (each file ≤ 200 lines).
 */
import { checkReadOnlyMode, envInt } from '../../src/modules/memory/vector/cli-contract.ts';
import { DEFAULT_ACTIVE_MODEL } from '../../src/modules/memory/vector/provenance.ts';
import {
  connect,
  preflight,
  printHeader,
  refuse,
  RefusalError,
  releaseAdvisoryLock,
  resolveScriptMode,
  takeAdvisoryLock,
  writeEvidence,
} from './kb-vector-lib.mjs';
import { runBenchmark } from './lib/benchmark/benchmark-artefact.mjs';
import { INTERIM_BANNER } from './lib/benchmark/benchmark-limits.mjs';
import { measureGates } from './lib/benchmark/benchmark-scan.mjs';

const argv = process.argv.slice(2);
const env = process.env;
const ACTIVE_MODEL = env.CODE_INTEL_EMBEDDING_MODEL || DEFAULT_ACTIVE_MODEL;
const CORPUS_SIZE = Math.max(1, envInt(env, 'KB_VECTOR_BENCH_CORPUS', 12000));
const QUERY_COUNT = Math.max(1, envInt(env, 'KB_VECTOR_BENCH_QUERIES', 200));
const SEED = envInt(env, 'KB_VECTOR_BENCH_SEED', 20261216);
const EF_SWEEP = [40, 80, 100, 200];
const KEEP_SEED = (env.KB_VECTOR_BENCH_KEEP_SEED ?? '1') === '1';
const RUN_LABEL = (env.KB_VECTOR_BENCH_RUN_LABEL ?? '').trim();
const CACHE_DIR = env.TRANSFORMERS_CACHE || `${process.cwd()}/.code-intel/models-cache`;
const RUN_ID = `kb-vector-benchmark-${new Date().toISOString().replace(/[:.]/g, '-')}`;
// The protocol knobs (P-2 / P-3 / P-8).
const REPETITIONS = Math.max(1, envInt(env, 'KB_VECTOR_BENCH_REPETITIONS', 5));
const WARMUP = Math.max(0, envInt(env, 'KB_VECTOR_BENCH_WARMUP', 20));
const BOOTSTRAP = Math.max(1, envInt(env, 'KB_VECTOR_BENCH_BOOTSTRAP', 10000));
const INTERIM_ALLOWED = (env.KB_VECTOR_BENCH_INTERIM ?? '') === '1';

let mode = 'PLAN';
let refusal = null;
try {
  const resolution = resolveScriptMode(argv, env);
  mode = resolution.mode;
  const readOnly = checkReadOnlyMode(argv, env);
  if (!readOnly.ok && mode !== 'APPLY') {
    refusal = new RefusalError(readOnly.code, readOnly.reason);
  }
} catch (err) {
  refusal = err;
}
printHeader(argv, env, mode);
if (refusal) refuse(refusal);

// P-4a (G-4) — the harness clock is sub-millisecond (`performance.now()`),
// never `Date.now()` (a 1 ms quantum would land directly on the p95 ratio).
const started = performance.now();
let conn = null;
let lockTaken = false;
try {
  conn = await connect(env);
  const engine = await preflight(conn, env, { requireWrite: mode === 'APPLY' });
  // B3 — the G-1 gate runs BEFORE the first write: a stale corpus refuses the
  // run unless the operator explicitly asks for an interim (provisional) run.
  const gates = await measureGates(conn);
  const staleRows = Number(gates.staleRows ?? 0);
  if (staleRows > 0 && !INTERIM_ALLOWED) {
    throw new RefusalError(
      'KB_VECTOR_BENCH_STALE_CORPUS',
      `the corpus holds ${staleRows} stale row(s) (needs_reindex = true) ⇒ G-1 fails; `
      + 're-embed first, or run with KB_VECTOR_BENCH_INTERIM=1 for a provisional measurement',
      { staleRows },
    );
  }
  const interim = staleRows > 0 && INTERIM_ALLOWED;
  if (interim) console.log(`[kb-vector] ${INTERIM_BANNER} (staleRows=${staleRows})`);
  if (mode === 'APPLY') {
    lockTaken = await takeAdvisoryLock(conn.client);
    if (!lockTaken) {
      throw new RefusalError('KB_VECTOR_MIGRATION_ALREADY_RUNNING',
        'another kb-vector run holds the advisory lock');
    }
  }
  const artefact = await runBenchmark(conn, engine, {
    mode,
    runId: RUN_ID,
    runLabel: RUN_LABEL || null,
    model: ACTIVE_MODEL,
    corpusSize: CORPUS_SIZE,
    queryCount: QUERY_COUNT,
    seed: SEED,
    efSweep: EF_SWEEP,
    keepSeed: KEEP_SEED,
    cacheDir: CACHE_DIR,
    startedAt: started,
    interim,
    repetitions: REPETITIONS,
    warmup: WARMUP,
    bootstrapResamples: BOOTSTRAP,
  });
  const payload = `${JSON.stringify(artefact, null, 2)}\n`;
  console.log(payload);
  writeEvidence(`kb-vector-benchmark-${mode.toLowerCase()}.report.json`, payload);
  writeEvidence('kb-vector-benchmark.json', payload);
  // The median-of-3 drill (AC-A.4) keeps every raw run beside the canonical
  // artefact — the name pattern `kb-vector-*.report.json` is preserved.
  if (RUN_LABEL) {
    writeEvidence(`kb-vector-benchmark-${mode.toLowerCase()}-${RUN_LABEL}.report.json`, payload);
  }
} catch (err) {
  refuse(err);
} finally {
  if (conn) {
    try { if (lockTaken) await releaseAdvisoryLock(conn.client); } catch (e) { console.error('[cleanup] releaseAdvisoryLock failed: ' + (e?.message ?? e)); }
    await conn.client.end().catch((e) => console.error('[cleanup] ' + (e?.message ?? e)));
  }
}
