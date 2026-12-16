/**
 * drain-tasks.mjs — the task lifecycle of the bounded drain.
 *
 * SA4E-467 (TDD §11). The dead-letter classification is NOT re-implemented
 * here: the decision is delegated to `decideDeadLetter` and the write to
 * `markDeadLettered` — both owned by SA4E-468 (TDD §11.3.1, hotspot H-3).
 * `context_overflow` is therefore NEVER dead-lettered (it is
 * `requeue_after_fix`).
 */
import { decideDeadLetter, markDeadLettered } from '../../../../src/modules/memory/task-queue/dead-letter.ts';
import { persistLiveEmbedding } from '../../../../src/modules/memory/vector/vector-writer.ts';
import { translatePlaceholders } from '../../../../src/database/adapters/pg-sql-utils.ts';
import { loadOnnxEmbedder } from '../kb-vector-onnx.mjs';

/** D-1 — the type-scoped candidate selection (SA4E-468's rows are never touched). */
export async function selectCandidates(conn, limit) {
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
export async function claim(conn, candidates, claimedIds) {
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
export async function processBatch(conn, runner, embedder, claimed, report, options) {
  let cursor = 0;
  const workers = Array.from({ length: Math.min(options.concurrency, claimed.length) }, async () => {
    while (cursor < claimed.length) {
      const task = claimed[cursor];
      cursor += 1;
      await processOne(conn, runner, embedder, task, report, options);
    }
  });
  await Promise.all(workers);
}

/** D-3 … D-6 — process one claimed task and apply the lifecycle. */
async function processOne(conn, runner, embedder, task, report, options) {
  try {
    const payload = JSON.parse(task.payload ?? '{}');
    const text = String(payload.text ?? '');
    const vector = await embedder(text);
    const existing = await conn.client.query(
      'SELECT backend_kind, needs_reindex FROM knowledge_vectors WHERE entry_id = $1',
      [task.entry_id]);
    const stale = existing.rowCount > 0 && existing.rows[0].needs_reindex === true;
    await persistLiveEmbedding(runner, options.logger, {
      entryId: task.entry_id,
      vector,
      modelId: options.model,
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
      // M10: a FAILED row MUST NOT carry `completed_at` — the row never
      // completed. The retry backoff (`next_attempt_at`) belongs to SA4E-468
      // (`backoff.ts`, migration 009) ⇒ this pass never writes a second
      // backoff, it only increments `retry_count`.
      await conn.client.query(
        `UPDATE pending_tasks SET status = 'FAILED', error = $1,
                retry_count = retry_count + 1 WHERE id = $2`,
        [raw, task.id]);
      report.failed += 1;
    }
    report.errors.push({ taskId: task.id, error: raw, errorClass: decision.errorClass });
  }
}

/** The `VectorSqlRunner` over the raw `pg` client. */
export function makeRunner(client) {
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
export async function loadDrainEmbedder(options) {
  return loadOnnxEmbedder({
    modelId: options.model,
    cacheDir: options.cacheDir,
    loggerName: 'kb-vector-drain',
    assertOnnx: true,
  });
}
