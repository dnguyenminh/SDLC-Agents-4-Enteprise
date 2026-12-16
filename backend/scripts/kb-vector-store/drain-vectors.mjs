/**
 * drain-vectors.mjs — the bounded drain of the `VECTOR_EMBEDDING` tasks.
 *
 * SA4E-467 (TDD §11). The drain is a BOUNDED BATCH LOOP, not a daemon:
 * `--limit` (KB_VECTOR_LIMIT), `--batch-size` (KB_VECTOR_BATCH_SIZE) and
 * `--concurrency` (KB_VECTOR_CONCURRENCY).
 *
 * The dead-letter classification is NOT re-implemented here: the decision is
 * delegated to `decideDeadLetter` and the write to `markDeadLettered` — both
 * owned by SA4E-468 (TDD §11.3.1, hotspot H-3). `context_overflow` is
 * therefore NEVER dead-lettered (it is `requeue_after_fix`).
 */
import { DEFAULT_ACTIVE_MODEL } from '../../src/modules/memory/vector/provenance.ts';
import { envInt } from '../../src/modules/memory/vector/cli-contract.ts';
import pino from 'pino';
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
import {
  claim,
  loadDrainEmbedder,
  makeRunner,
  processBatch,
  selectCandidates,
} from './lib/drain/drain-tasks.mjs';
import { assertModelSpace } from './lib/guard/model-space.mjs';

const argv = process.argv.slice(2);
const env = process.env;
const ACTIVE_MODEL = env.CODE_INTEL_EMBEDDING_MODEL || DEFAULT_ACTIVE_MODEL;
const LIMIT = Math.max(1, envInt(env, 'KB_VECTOR_LIMIT', 244));
const BATCH_SIZE = Math.max(1, envInt(env, 'KB_VECTOR_BATCH_SIZE', 50));
const CONCURRENCY = Math.max(1, envInt(env, 'KB_VECTOR_CONCURRENCY', 2));
const CACHE_DIR = env.TRANSFORMERS_CACHE || `${process.cwd()}/.code-intel/models-cache`;
const logger = pino({ name: 'kb-vector-drain' });

let mode = 'PLAN';
let refusal = null;
try {
  mode = resolveScriptMode(argv, env).mode;
} catch (err) {
  refusal = err;
}
printHeader(argv, env, mode);
if (refusal) refuse(refusal);

const started = Date.now();
let conn = null;
let lockTaken = false;
try {
  conn = await connect(env);
  const engine = await preflight(conn, env, { requireWrite: mode === 'APPLY' });
  if (mode === 'APPLY') {
    lockTaken = await takeAdvisoryLock(conn.client);
    if (!lockTaken) {
      throw new RefusalError('KB_VECTOR_MIGRATION_ALREADY_RUNNING',
        'another kb-vector run holds the advisory lock');
    }
  }
  const report = await runDrain(conn, engine);
  console.log(JSON.stringify(report, null, 2));
  writeEvidence(`kb-vector-drain-${mode.toLowerCase()}.report.json`, `${JSON.stringify(report, null, 2)}\n`);
} catch (err) {
  refuse(err);
} finally {
  if (conn) {
    try { if (lockTaken) await releaseAdvisoryLock(conn.client); } catch { /* ignore */ }
    await conn.client.end().catch(() => undefined);
  }
}

/** The drain body. */
async function runDrain(conn, engine) {
  const report = {
    mode: mode === 'APPLY' ? 'apply' : 'plan',
    claimed: 0,
    completed: 0,
    failed: 0,
    deadLettered: 0,
    skipped: 0,
    errors: [],
    backendKind: null,
    model: ACTIVE_MODEL,
    // M10: the retry backoff (`next_attempt_at`) is owned by SA4E-468
    // (`backoff.ts`, migration 009) — this pass never writes it.
    backoffOwner: 'SA4E-468',
    durationMs: 0,
    measuredAt: new Date().toISOString(),
    engine,
  };

  const candidates = await selectCandidates(conn, LIMIT);
  report.candidates = candidates.length;
  if (mode === 'PLAN') {
    report.skipped = candidates.length;
    report.durationMs = Date.now() - started;
    return report;
  }

  const embedder = await loadDrainEmbedder({ model: ACTIVE_MODEL, cacheDir: CACHE_DIR });
  const runner = makeRunner(conn.client);
  // B2 (RE-A-2) — the model-space guard runs BEFORE the first write: a
  // mismatch aborts with `KB_VECTOR_MODEL_MISMATCH` and ZERO writes.
  const guard = await assertModelSpace(conn.client, ACTIVE_MODEL, logger);
  report.modelSpace = { corpusModels: guard.corpusModels, targetModel: guard.activeModel };
  const options = {
    concurrency: CONCURRENCY,
    model: ACTIVE_MODEL,
    logger,
  };

  let remaining = LIMIT;
  while (remaining > 0) {
    const batch = (await selectCandidates(conn, Math.min(BATCH_SIZE, remaining)))
      .filter((t) => !claimedIds.has(t.id));
    if (batch.length === 0) break;
    const claimed = await claim(conn, batch, claimedIds);
    report.claimed += claimed.length;
    remaining -= claimed.length;
    if (claimed.length === 0) continue;
    await processBatch(conn, runner, embedder, claimed, report, options);
  }

  report.durationMs = Date.now() - started;
  return report;
}

/** The ids already claimed in this run (the candidate list is re-read per batch). */
const claimedIds = new Set();
