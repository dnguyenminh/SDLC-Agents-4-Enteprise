/**
 * drain-lifecycle.mjs — the terminal-state lifecycle of ONE claimed task.
 *
 * SA4E-467 (TDD §11.5.1a, ST-1 … ST-5). The lifecycle lives here so that
 * `drain-tasks.mjs` stays a thin selection/claim layer:
 *
 *   - ST-1 / ST-4 — the stale-text guard runs BEFORE the embedding: a vanished
 *     entry ⇒ `entry_not_found`, an empty current text ⇒ `invalid_payload`
 *     (both through the 468 taxonomy — no new class);
 *   - ST-2 / ST-3 — the hashes decide WHAT is embedded: the payload text when
 *     they match, the entry's CURRENT text when they do not;
 *   - RA-4 — the writer receives the text that was ACTUALLY embedded ⇒ the
 *     `content_hash` of the row is the hash of that text;
 *   - ST-5 — EVERY exit path ends the task in a terminal state. The task is
 *     NEVER left at `PROCESSING`;
 *   - F-3 — a payload that is not valid JSON is prefixed with the 468 class
 *     (`invalid_json: …`) BEFORE the classification ⇒ it is DEAD-LETTERED
 *     (never retried as an `unknown` error).
 */
import { decideDeadLetter, markDeadLettered } from '../../../../src/modules/memory/task-queue/dead-letter.ts';
import { computeBackoff } from '../../../../src/modules/memory/task-queue/backoff.ts';
import { persistLiveEmbedding } from '../../../../src/modules/memory/vector/vector-writer.ts';
import {
  guardLiveWrite,
  KbVectorModelMismatchError,
} from '../../../../src/modules/memory/vector/model-space-guard.ts';
import { evaluateStaleText } from './drain-guard.mjs';

/**
 * The 468 class of a payload that is not valid JSON (TDD §4.3 — the class
 * ALREADY exists in the taxonomy of SA4E-468).
 */
const INVALID_JSON_CLASS = 'invalid_json';

/**
 * F-3 — the payload of the task, parsed.
 *
 * `decideDeadLetter` classifies the RAW error text (`e.startsWith('invalid_json')`)
 * ⇒ a bare `JSON.parse` message ("Unexpected token …") would be classified as
 * `unknown` ⇒ `ACTIONS.unknown = retry_with_backoff` ⇒ the task would be
 * FAILED + retried instead of dead-lettered (ST-4 of the 468 taxonomy).
 *
 * The prefix is added HERE (in 467) ⇒ the 468 module stays untouched (H-3).
 * Every OTHER error keeps its original text (the prefix is NOT applied to it).
 */
function parsePayload(payload) {
  try {
    return JSON.parse(payload ?? '{}');
  } catch (err) {
    const raw = err instanceof Error ? err.message : String(err);
    throw new Error(`${INVALID_JSON_CLASS}: ${raw}`);
  }
}

/**
 * G-2 (RE-A-2) — the model-space guard of ONE BATCH.
 *
 * The guard is a CORPUS-level precondition (the corpus must live in exactly
 * one vector space) ⇒ it is evaluated BEFORE the per-task stale-text branch
 * (ST-1 … ST-4): a corpus in another space ⇒ EVERY write of the batch is
 * refused ⇒ ZERO write + the machine-readable code
 * `KB_VECTOR_MODEL_MISMATCH`.
 *
 * The canonical writer (`persistLiveEmbedding`) re-evaluates the guard per
 * write (the defence in depth of RE-A-7) — this call makes the refusal
 * happen BEFORE the embedding (no wasted ONNX inference).
 */
export async function assertBatchModelSpace(runner, model) {
  const guard = await guardLiveWrite(runner, model);
  if (guard.ok) return guard;
  throw new KbVectorModelMismatchError(
    guard.reason ?? 'the model does not match the corpus space',
    { targetModel: model, corpusModels: guard.corpusModels },
  );
}

/**
 * Process one claimed task and apply the lifecycle.
 *
 * `report` accumulates the counters of §11.2 D-7 + the stale-text counters of
 * §11.5 (`payloadStale` / `payloadStaleRows`).
 */
export async function processOne(conn, runner, embedder, task, report, options) {
  try {
    const payload = parsePayload(task.payload);
    const payloadText = String(payload.text ?? '');
    // ST-1 / ST-4 — the guard decides BEFORE anything is embedded.
    const guard = evaluateStaleText(task, payloadText);
    if (guard.deadLetterClass) {
      await markDeadLettered(runner, task.id, guard.deadLetterClass, guard.reason);
      report.deadLettered = (report.deadLettered ?? 0) + 1;
      report.errors.push({
        taskId: task.id, error: guard.reason, errorClass: guard.deadLetterClass,
      });
      return;
    }
    if (!guard.evaluated) {
      // The candidate does NOT carry the entry join ⇒ the guard could not be
      // evaluated. The drain's candidate query ALWAYS selects it ⇒ this is
      // only reachable for a caller that bypassed `selectCandidates` ⇒ the
      // counter + the WARN make it visible (never silent).
      report.guardNotEvaluated = (report.guardNotEvaluated ?? 0) + 1;
      options.logger?.warn(
        { taskId: task.id, entry_id: task.entry_id, component: 'kb-vector-drain' },
        'the stale-text guard could not be evaluated — the candidate does not carry the entry join',
      );
    }
    // ST-3 — the divergence is reported (and the CURRENT text is embedded).
    if (guard.stale) {
      report.payloadStale = (report.payloadStale ?? 0) + 1;
      report.payloadStaleRows = report.payloadStaleRows ?? [];
      report.payloadStaleRows.push(guard.detail);
    }
    const vector = await embedder(guard.textToEmbed);
    const existing = await conn.client.query(
      'SELECT backend_kind, needs_reindex FROM knowledge_vectors WHERE entry_id = $1',
      [task.entry_id]);
    const stale = existing.rowCount > 0 && existing.rows[0].needs_reindex === true;
    await persistLiveEmbedding(runner, options.logger, {
      entryId: task.entry_id,
      vector,
      modelId: options.model,
      // RA-4 — the hash of the vector is the hash of the text that was
      // ACTUALLY embedded (never of the stale payload).
      text: guard.textToEmbed,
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
    report.errors.push({ taskId: task.id, error: raw });
    await terminateTask(conn, runner, task, raw, report);
  }
}

/**
 * ST-5 — the terminal write of a FAILED task.
 *
 * The classification comes from SA4E-468 (`decideDeadLetter`); a terminal
 * verdict is dead-lettered through `markDeadLettered`, anything else is a
 * transient `FAILED` + `retry_count + 1`.
 */
export async function terminateTask(conn, runner, task, raw, report) {
  const decision = decideDeadLetter(raw);
  try {
    if (decision.terminal) {
      await markDeadLettered(runner, task.id, decision.errorClass, raw);
      report.deadLettered = (report.deadLettered ?? 0) + 1;
      return;
    }
    // M10: a FAILED row MUST NOT carry `completed_at` — the row never
    // completed. The retry backoff (`next_attempt_at`) belongs to SA4E-468
    // (`backoff.ts`, migration 009) ⇒ this pass never writes it.
    await conn.client.query(
      `UPDATE pending_tasks SET status = 'FAILED', started_at = NULL, error = $1,
              retry_count = retry_count + 1 WHERE id = $2`,
      [raw, task.id]);
    report.failed = (report.failed ?? 0) + 1;
  } catch (terminalErr) {
    // ST-5 — even the terminal write failed ⇒ the task MUST NOT stay
    // PROCESSING ⇒ it is restored to PENDING with the backoff of SA4E-468.
    await restorePending(conn, task, terminalErr);
    report.failed = (report.failed ?? 0) + 1;
  }
}

/**
 * ST-5 (iv) — the last-resort restoration.
 *
 * The task returns to `PENDING` with `started_at = NULL` and the backoff of
 * SA4E-468 (`next_attempt_at`). When the schema has no `next_attempt_at`
 * column the restoration still happens (without the backoff) ⇒ the task is
 * never left at `PROCESSING`.
 */
async function restorePending(conn, task, cause) {
  const message = cause instanceof Error ? cause.message : String(cause);
  const backoff = computeBackoff(Number(task.retry_count ?? 0));
  try {
    await conn.client.query(
      `UPDATE pending_tasks SET status = 'PENDING', started_at = NULL, error = $1,
              next_attempt_at = $2 WHERE id = $3`,
      [message, backoff.nextAttemptAt, task.id]);
  } catch (err) {
    if (err?.code !== '42703') throw err; // ONLY a missing next_attempt_at column (pre-009 schema) falls back
    await conn.client.query(
      `UPDATE pending_tasks SET status = 'PENDING', started_at = NULL, error = $1 WHERE id = $2`,
      [message, task.id]);
  }
}
