/**
 * SA4E-467 / SA4E-479 — the terminal-state lifecycle of ONE claimed drain task (TDD §11.5.1a,
 * ST-1 … ST-5, F-3, RA-4), moved from scripts/kb-vector-store/lib/drain/drain-lifecycle.mjs.
 * Every exit path ends the task in a terminal state; it is NEVER left at PROCESSING.
 */
import { computeBackoff } from '../../../../../task-queue/backoff.js';
import { decideDeadLetter, markDeadLettered } from '../../../../../task-queue/dead-letter.js';
import { guardLiveWrite, KbVectorModelMismatchError } from '../../../../../vector/model-space-guard.js';
import { persistLiveEmbedding } from '../../../../../vector/vector-writer.js';
import type { ClientConn } from '../migrate/migrate-plan.js';
import type { VectorLogger } from '../model-space.js';
import { evaluateStaleText } from './drain-guard.js';

/** The 468 class of a payload that is not valid JSON. */
const INVALID_JSON_CLASS = 'invalid_json';

/** Options of one task run. */
export interface DrainTaskOptions { readonly model: string; readonly concurrency: number; readonly logger?: VectorLogger }

/** F-3: parse the payload; a JSON error is prefixed with the 468 class so it is dead-lettered. */
function parsePayload(payload: string | null | undefined): any {
  try {
    return JSON.parse(payload ?? '{}');
  } catch (err) {
    throw new Error(`${INVALID_JSON_CLASS}: ${err instanceof Error ? err.message : String(err)}`);
  }
}

/** G-2 (RE-A-2): the corpus-level model-space guard of ONE batch. */
export async function assertBatchModelSpace(runner: any, model: string) {
  const guard = await guardLiveWrite(runner, model);
  if (guard.ok) return guard;
  throw new KbVectorModelMismatchError(guard.reason ?? 'the model does not match the corpus space',
    { targetModel: model, corpusModels: guard.corpusModels });
}

/** Dead-letter the task when the guard says so; true = handled. */
async function handleGuardDeadLetter(runner: any, task: any, guard: Record<string, any>, report: Record<string, any>): Promise<boolean> {
  if (!guard.deadLetterClass) return false;
  await markDeadLettered(runner, task.id, guard.deadLetterClass, guard.reason);
  report.deadLettered = (report.deadLettered ?? 0) + 1;
  report.errors.push({ taskId: task.id, error: guard.reason, errorClass: guard.deadLetterClass });
  return true;
}

/** Publish the guard counters (not evaluated = WARN, stale = ST-3 detail). */
function noteGuard(task: any, guard: Record<string, any>, report: Record<string, any>, options: DrainTaskOptions): void {
  if (!guard.evaluated) {
    report.guardNotEvaluated = (report.guardNotEvaluated ?? 0) + 1;
    options.logger?.warn({ taskId: task.id, entry_id: task.entry_id, component: 'kb-vector-drain' },
      'the stale-text guard could not be evaluated — the candidate does not carry the entry join');
  }
  if (guard.stale) {
    report.payloadStale = (report.payloadStale ?? 0) + 1;
    report.payloadStaleRows = report.payloadStaleRows ?? [];
    report.payloadStaleRows.push(guard.detail);
  }
}

/** Embed the chosen text, persist it (RA-4 hash of the embedded text) and complete the task. */
async function embedAndComplete(conn: ClientConn, runner: any, embedder: (t: string) => Promise<number[]>, task: any, text: string, options: DrainTaskOptions): Promise<void> {
  const vector = await embedder(text);
  const existing = await conn.client.query('SELECT backend_kind, needs_reindex FROM knowledge_vectors WHERE entry_id = $1', [task.entry_id]);
  const stale = (existing.rowCount ?? 0) > 0 && existing.rows[0].needs_reindex === true;
  await persistLiveEmbedding(runner, options.logger as never, {
    entryId: task.entry_id, vector, modelId: options.model, text, source: null,
    provenanceSource: stale ? 'onnx_reembed' : 'live_onnx', provenanceConfidence: stale ? 'verified_recompute' : 'measured',
  } as never);
  await conn.client.query(`UPDATE pending_tasks SET status = 'COMPLETED', completed_at = NOW() WHERE id = $1`, [task.id]);
}

/** Process one claimed task and apply the lifecycle. */
export async function processOne(conn: ClientConn, runner: any, embedder: (t: string) => Promise<number[]>, task: any, report: Record<string, any>, options: DrainTaskOptions): Promise<void> {
  try {
    const payloadText = String(parsePayload(task.payload).text ?? '');
    const guard = evaluateStaleText(task, payloadText);
    if (await handleGuardDeadLetter(runner, task, guard, report)) return;
    noteGuard(task, guard, report, options);
    await embedAndComplete(conn, runner, embedder, task, guard.textToEmbed, options);
    report.completed += 1;
  } catch (err) {
    const raw = err instanceof Error ? err.message : String(err);
    report.errors.push({ taskId: task.id, error: raw });
    await terminateTask(conn, runner, task, raw, report);
  }
}

/** ST-5: terminal write of a FAILED task (468 classification); last resort = back to PENDING. */
export async function terminateTask(conn: ClientConn, runner: any, task: any, raw: string, report: Record<string, any>): Promise<void> {
  const decision = decideDeadLetter(raw);
  try {
    if (decision.terminal) {
      await markDeadLettered(runner, task.id, decision.errorClass, raw);
      report.deadLettered = (report.deadLettered ?? 0) + 1;
      return;
    }
    // M10: a FAILED row never carries completed_at; the backoff belongs to SA4E-468.
    await conn.client.query(
      `UPDATE pending_tasks SET status = 'FAILED', started_at = NULL, error = $1,
              retry_count = retry_count + 1 WHERE id = $2`, [raw, task.id]);
    report.failed = (report.failed ?? 0) + 1;
  } catch (terminalErr) {
    await restorePending(conn, task, terminalErr);
    report.failed = (report.failed ?? 0) + 1;
  }
}

/** ST-5 (iv): restore to PENDING with the 468 backoff; pre-009 schema (42703) restores without it. */
async function restorePending(conn: ClientConn, task: any, cause: unknown): Promise<void> {
  const message = cause instanceof Error ? cause.message : String(cause);
  const backoff = computeBackoff(Number(task.retry_count ?? 0));
  try {
    await conn.client.query(
      `UPDATE pending_tasks SET status = 'PENDING', started_at = NULL, error = $1,
              next_attempt_at = $2 WHERE id = $3`, [message, backoff.nextAttemptAt, task.id]);
  } catch (err) {
    if ((err as { code?: string })?.code !== '42703') throw err; // ONLY a missing next_attempt_at column falls back
    await conn.client.query(`UPDATE pending_tasks SET status = 'PENDING', started_at = NULL, error = $1 WHERE id = $2`, [message, task.id]);
  }
}
