/**
 * SA4E-467 / SA4E-479 — candidate selection + claim of the bounded drain (TDD §11, D30), moved from
 * scripts/kb-vector-store/lib/drain/drain-tasks.mjs. Dead-letter decisions stay with SA4E-468.
 */
import { translatePlaceholders } from '../../../../../../../database/adapters/pg-sql-utils.js';
import type { PgQueryClient } from '../../../models/ExecutorContract.js';
import type { ClientConn } from '../migrate/migrate-plan.js';
import { loadOnnxEmbedder } from '../vector-onnx.js';
import { assertBatchModelSpace, processOne, terminateTask, type DrainTaskOptions } from './drain-lifecycle.js';
import { buildCandidateCountSql, buildCandidateSql, DRAIN_SCOPE_ALL, STALE_VECTOR_ROWS_SQL } from './drain-scope.js';

/** D-1 / HI-1 / HI-3 / ST-1: the scoped candidate selection (entry text joined in). */
export async function selectCandidates(conn: ClientConn, limit: number, scope: string = DRAIN_SCOPE_ALL): Promise<any[]> {
  return (await conn.client.query(buildCandidateSql(scope), [limit])).rows;
}

/** The candidate COUNT per scope, measured BEFORE the claim. */
export async function countCandidates(conn: ClientConn): Promise<{ all: number; stale: number }> {
  const res = await conn.client.query(buildCandidateCountSql());
  return { all: Number(res.rows[0]?.all_count ?? 0), stale: Number(res.rows[0]?.stale_count ?? 0) };
}

/** The number of rows that still need a re-embed (the BU-1 ceiling). */
export async function countStaleVectorRows(conn: ClientConn): Promise<number> {
  return Number((await conn.client.query(STALE_VECTOR_ROWS_SQL)).rows[0]?.c ?? 0);
}

/** D-2: the atomic claim (optimistic lock, same as claimBatch). */
export async function claim(conn: ClientConn, candidates: readonly any[], claimedIds: Set<unknown>): Promise<any[]> {
  const claimed: any[] = [];
  for (const task of candidates) {
    const res = await conn.client.query(
      `UPDATE pending_tasks SET status = 'PROCESSING', started_at = NOW()
        WHERE id = $1 AND status = 'PENDING' AND task_type = 'VECTOR_EMBEDDING'`, [task.id]);
    if ((res.rowCount ?? 0) > 0) { claimed.push(task); claimedIds.add(task.id); }
  }
  return claimed;
}

/** G-2: the batch model-space guard; on refusal every claimed task is terminated (zero write). */
async function guardBatch(conn: ClientConn, runner: any, claimed: readonly any[], report: Record<string, any>, model: string): Promise<boolean> {
  try {
    await assertBatchModelSpace(runner, model);
    return true;
  } catch (err) {
    const raw = err instanceof Error ? err.message : String(err);
    for (const task of claimed) {
      report.errors.push({ taskId: task.id, error: raw });
      await terminateTask(conn, runner, task, raw, report);
    }
    return false;
  }
}

/** Process the claimed batch with a bounded concurrency. */
export async function processBatch(conn: ClientConn, runner: any, embedder: (t: string) => Promise<number[]>, claimed: any[], report: Record<string, any>, options: DrainTaskOptions): Promise<void> {
  if (!(await guardBatch(conn, runner, claimed, report, options.model))) return;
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

/** The `VectorSqlRunner` over the raw pg client. */
export function makeRunner(client: PgQueryClient) {
  return {
    getEngine: () => 'postgresql',
    runAsync: async (sql: string, params: unknown[] = []) => ({ changes: (await client.query(translatePlaceholders(sql), params)).rowCount }),
    allAsync: async (sql: string, params: unknown[] = []) => (await client.query(translatePlaceholders(sql), params)).rows,
  };
}

/** F-1: load the REAL ONNX backend; a hash fallback aborts instead of writing. */
export async function loadDrainEmbedder(options: { model: string; cacheDir: string }) {
  return loadOnnxEmbedder({ modelId: options.model, cacheDir: options.cacheDir, loggerName: 'kb-vector-drain', assertOnnx: true });
}
