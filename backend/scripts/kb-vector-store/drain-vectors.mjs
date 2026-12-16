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
import { decideDeadLetter, markDeadLettered } from '../../src/modules/memory/task-queue/dead-letter.ts';
import { persistLiveEmbedding } from '../../src/modules/memory/vector/vector-writer.ts';
import { DEFAULT_ACTIVE_MODEL } from '../../src/modules/memory/vector/provenance.ts';
import { envInt } from '../../src/modules/memory/vector/cli-contract.ts';
import { translatePlaceholders } from '../../src/database/adapters/pg-sql-utils.ts';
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

  const embedder = await loadEmbedder();
  const runner = makeRunner(conn.client);

  let remaining = LIMIT;
  while (remaining > 0) {
    const batch = (await selectCandidates(conn, Math.min(BATCH_SIZE, remaining)))
      .filter((t) => !claimedIds.has(t.id));
    if (batch.length === 0) break;
    const claimed = await claim(conn, batch);
    report.claimed += claimed.length;
    remaining -= claimed.length;
    if (claimed.length === 0) continue;
    await processBatch(conn, runner, embedder, claimed, report);
  }

  report.durationMs = Date.now() - started;
  return report;
}

/** The ids already claimed in this run (the candidate list is re-read per batch). */
const claimedIds = new Set();

/** D-1 — the type-scoped candidate selection (SA4E-468's rows are never touched). */
async function selectCandidates(conn, limit) {
  const res = await conn.client.query(
    `SELECT id, entry_id, payload, retry_count, max_retries
       FROM pending_tasks
      WHERE task_type = 'VECTOR_EMBEDDING' AND status = 'PENDING'
      ORDER BY priority DESC, created_at ASC
      LIMIT $1`,
    [limit]);
  return res.rows;
}

/** D-2 — the atomic claim (the same optimistic lock as `claimBatch`). */
async function claim(conn, candidates) {
  const claimed = [];
  for (const task of candidates) {
    const res = await conn.client.query(
      `UPDATE pending_tasks SET status = 'PROCESSING', started_at = NOW()
        WHERE id = $1 AND status = 'PENDING' AND task_type = 'VECTOR_EMBEDDING'`,
      [task.id]);
    if (res.rowCount > 0) { claimed.push(task); claimedIds.add(task.id); }
  }
  return claimed;
}

/** Process the claimed batch with a bounded concurrency. */
async function processBatch(conn, runner, embedder, claimed, report) {
  let cursor = 0;
  const workers = Array.from({ length: Math.min(CONCURRENCY, claimed.length) }, async () => {
    while (cursor < claimed.length) {
      const task = claimed[cursor];
      cursor += 1;
      await processOne(conn, runner, embedder, task, report);
    }
  });
  await Promise.all(workers);
}

/** D-3 … D-6 — process one claimed task and apply the lifecycle. */
async function processOne(conn, runner, embedder, task, report) {
  try {
    const payload = JSON.parse(task.payload ?? '{}');
    const text = String(payload.text ?? '');
    const vector = await embedder(text);
    const existing = await conn.client.query(
      'SELECT backend_kind, needs_reindex FROM knowledge_vectors WHERE entry_id = $1',
      [task.entry_id]);
    const stale = existing.rowCount > 0 && existing.rows[0].needs_reindex === true;
    await persistLiveEmbedding(runner, logger, {
      entryId: task.entry_id,
      vector,
      modelId: ACTIVE_MODEL,
      text,
      source: null,
      provenanceSource: stale ? 'onnx_reembed' : 'live_onnx',
      provenanceConfidence: stale ? 'verified_recompute' : 'measured',
    });
    await conn.client.query(
      `UPDATE pending_tasks SET status = 'COMPLETED', completed_at = NOW() WHERE id = $1`,
      [task.id]);
    report.completed += 1;
  } catch (err) {
    const raw = err instanceof Error ? err.message : String(err);
    const decision = decideDeadLetter(raw);
    if (decision.terminal) {
      await markDeadLettered(runner, task.id, decision.errorClass, raw);
      report.deadLettered += 1;
    } else if (decision.action === 'requeue_after_fix') {
      await conn.client.query(
        `UPDATE pending_tasks SET status = 'FAILED', started_at = NULL, error = $1,
                retry_count = retry_count + 1 WHERE id = $2`,
        [raw, task.id]);
      report.failed += 1;
    } else {
      await conn.client.query(
        `UPDATE pending_tasks SET status = 'FAILED', error = $1,
                retry_count = retry_count + 1, completed_at = NOW() WHERE id = $2`,
        [raw, task.id]);
      report.failed += 1;
    }
    report.errors.push({ taskId: task.id, error: raw, errorClass: decision.errorClass });
  }
}

/** The `VectorSqlRunner` over the raw `pg` client. */
function makeRunner(client) {
  return {
    getEngine: () => 'postgresql',
    runAsync: async (sql, params = []) => {
      const res = await client.query(translatePlaceholders(sql), params);
      return { changes: res.rowCount };
    },
    allAsync: async (sql, params = []) => (await client.query(translatePlaceholders(sql), params)).rows,
  };
}

/**
 * Load the REAL ONNX backend.
 *
 * F-1 (TDD §4.6.5): the drain asserts the backend is ONNX. A hash fallback
 * would poison the ONNX space ⇒ the pass aborts instead of writing.
 */
async function loadEmbedder() {
  const { OnnxEmbeddingBackend } = await import('../../src/engine/parsers/embedding/OnnxEmbeddingBackend.ts');
  const backend = new OnnxEmbeddingBackend({
    modelId: ACTIVE_MODEL,
    cacheDir: CACHE_DIR,
    quantized: true,
    logger,
  });
  if (backend.kind !== 'onnx') {
    throw new RefusalError('KB_VECTOR_BACKEND_NOT_ONNX',
      `the active embedding backend is ${backend.kind} — the drain refuses to write`);
  }
  return (text) => backend.generate(text);
}
