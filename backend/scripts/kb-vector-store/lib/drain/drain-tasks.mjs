/**
 * drain-tasks.mjs — the candidate selection + the claim of the bounded drain.
 *
 * SA4E-467 (TDD §11). The dead-letter classification is NOT re-implemented
 * here: the decision is delegated to `decideDeadLetter` and the write to
 * `markDeadLettered` — both owned by SA4E-468 (TDD §11.3.1, hotspot H-3).
 * `context_overflow` is therefore NEVER dead-lettered (it is
 * `requeue_after_fix`).
 *
 * D30 (v3.2) — two normative additions:
 *   - the candidate SELECT carries the SCOPE and the BACKOFF predicate in the
 *     SAME statement (HI-1 / HI-3) and JOINs the entry's CURRENT text in
 *     (ST-1) — see `drain-scope.mjs`;
 *   - the stale-text guard (ST-1 … ST-4) and the NO-ORPHAN `PROCESSING`
 *     invariant (ST-5) — see `drain-lifecycle.mjs`.
 */
import { translatePlaceholders } from '../../../../src/database/adapters/pg-sql-utils.ts';
import { loadOnnxEmbedder } from '../kb-vector-onnx.mjs';
import {
  DRAIN_SCOPE_ALL,
  STALE_VECTOR_ROWS_SQL,
  buildCandidateCountSql,
  buildCandidateSql,
} from './drain-scope.mjs';
import { processOne, assertBatchModelSpace, terminateTask } from './drain-lifecycle.mjs';

/**
 * D-1 / HI-1 / HI-3 / ST-1 — the type-scoped candidate selection.
 *
 * The scope predicate and the backoff predicate are in the SAME statement
 * (SA4E-468's rows are never touched) and the entry's current text is JOINed
 * in so that the stale-text guard has it.
 */
export async function selectCandidates(conn, limit, scope = DRAIN_SCOPE_ALL) {
  const res = await conn.client.query(buildCandidateSql(scope), [limit]);
  return res.rows;
}

/** The candidate COUNT per scope — measured BEFORE the claim (the report contract). */
export async function countCandidates(conn) {
  const res = await conn.client.query(buildCandidateCountSql());
  return {
    all: Number(res.rows[0]?.all_count ?? 0),
    stale: Number(res.rows[0]?.stale_count ?? 0),
  };
}

/** The number of the rows that still need a re-embed (the BU-1 ceiling). */
export async function countStaleVectorRows(conn) {
  const res = await conn.client.query(STALE_VECTOR_ROWS_SQL);
  return Number(res.rows[0]?.c ?? 0);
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
  // G-2 (RE-A-2) — the model-space guard runs BEFORE the batch: a corpus in
  // another vector space ⇒ every write of the batch is refused (zero write)
  // with the code `KB_VECTOR_MODEL_MISMATCH`. It is a CORPUS-level
  // precondition ⇒ it precedes the per-task stale-text branch (ST-1 … ST-4).
  try {
    await assertBatchModelSpace(runner, options.model);
  } catch (err) {
    const raw = err instanceof Error ? err.message : String(err);
    for (const task of claimed) {
      report.errors.push({ taskId: task.id, error: raw });
      await terminateTask(conn, runner, task, raw, report);
    }
    return;
  }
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
