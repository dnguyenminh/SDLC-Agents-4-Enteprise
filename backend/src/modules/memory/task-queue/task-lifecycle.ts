/**
 * TaskWorker lifecycle helpers — extracted from TaskWorker (BR-18).
 * Startup recovery, progress lookup, config patching and task error handling.
 *
 * SA4E-468: the error handling is CLASS-DRIVEN (TDD §4.4) — the pure
 * `decideDeadLetter` decides the verdict, so the worker, the drain runner and
 * the re-queue can never disagree about a failure.
 */
import type { Logger } from 'pino';
import type { PendingTask } from './models.js';
import type { PendingTaskRepository } from './PendingTaskRepository.js';
import type { TaskWorkerConfig } from './TaskWorkerConfig.js';
import type { TaskWorkerStats } from './TaskWorker.js';
import { decideDeadLetter } from './dead-letter.js';
import { computeBackoff } from './backoff.js';
import { isMissingColumnError } from './missing-column.js';
import pino from 'pino';

const lifecycleLogger = pino({ name: 'task-lifecycle' });

/** Upper bound for parallel task processing — guards against runaway config. */
export const MAX_CONCURRENCY = 64;

/** SA4E-99: Get current progress info (file being processed). */
export async function getWorkerProgress(repo: PendingTaskRepository): Promise<{ file: string | null } | null> {
  const active = await repo.getFirstByStatus('PROCESSING');
  if (!active) return null;
  try {
    const payload = JSON.parse(active.payload);
    return { file: payload.filePath || payload.file_path || payload.source || null };
  } catch (err) {
    lifecycleLogger.warn({ err, taskId: active.id }, '[task-lifecycle] progress payload is not valid JSON');
    return null;
  }
}

/**
 * Update mutable config fields at runtime — no restart needed.
 * Called when admin changes taskWorker config via Admin UI.
 * Supported keys: concurrency (1-MAX_CONCURRENCY), baseInterval, maxInterval.
 */
export function applyConfigPatch(
  config: TaskWorkerConfig, patch: Partial<Pick<TaskWorkerConfig, 'concurrency' | 'baseInterval' | 'maxInterval'>>, logger: Logger,
): void {
  if (patch.concurrency !== undefined && Number.isFinite(patch.concurrency)) {
    // Clamp to [1, MAX_CONCURRENCY]. Admin-configured values (e.g. 30) are honored;
    // only truly out-of-range values are bounded.
    (config as any).concurrency = Math.max(1, Math.min(patch.concurrency, MAX_CONCURRENCY));
  }
  if (patch.baseInterval !== undefined) (config as any).baseInterval = patch.baseInterval;
  if (patch.maxInterval !== undefined) (config as any).maxInterval = patch.maxInterval;
  logger.info(
    { concurrency: config.concurrency, baseInterval: config.baseInterval },
    '[TaskWorker] Config updated live',
  );
}

/**
 * Reset ALL tasks stuck in PROCESSING to PENDING on startup.
 * Called once at start() — handles server restart/crash recovery immediately,
 * no need to wait for staleThreshold timeout.
 */
export async function resetProcessingOnStartup(repo: PendingTaskRepository, logger: Logger): Promise<number> {
  const result = await repo.resetAllProcessing();
  if (result > 0) logger.info({ reset: result }, 'TaskWorker: reset stuck PROCESSING tasks on startup');
  return result;
}

/** Purge superseded COMPLETED tasks on startup to bound pending_tasks growth. */
export async function purgeSupersededOnStartup(repo: PendingTaskRepository, logger: Logger): Promise<number> {
  const purged = await repo.purgeSupersededCompleted();
  if (purged > 0) logger.info({ purged }, 'TaskWorker: purged superseded COMPLETED tasks on startup');
  return purged;
}

export async function recoverStaleTasks(repo: PendingTaskRepository, config: TaskWorkerConfig, logger: Logger): Promise<number> {
  const recovered = await repo.recoverStaleTasks(config.staleThreshold);
  if (recovered > 0) logger.info({ recovered }, 'Recovered stale tasks');
  return recovered;
}

export async function getWorkerStats(repo: PendingTaskRepository, isRunning: boolean, lastPollAt: string | null): Promise<TaskWorkerStats> {
  const dbStats = await repo.getStats();
  return { ...dbStats, isRunning, lastPollAt };
}

/**
 * Handle a failed task — the CLASS-DRIVEN contract (TDD §4.4).
 *
 * - `terminal` (invalid_json / invalid_payload / entry_not_found /
 *   symbol_not_found / invalid_utf8 / auth / budget) ⇒ `markFailed` +
 *   the dead-letter marker. The row is RETAINED — it is never deleted.
 * - `recoverable_after_fix` (`context_overflow`) ⇒ `markFailed` WITHOUT a
 *   backoff and WITHOUT a re-queue — the operator re-queues it explicitly
 *   after the overflow fix (TDD §7.2.2).
 * - `retryable` (network / provider_5xx / timeout / rate_limit / unknown) ⇒
 *   `markFailed` + the backoff gate (`next_attempt_at`); when the retries are
 *   exhausted the row is dead-lettered (TDD §6.1).
 */
export async function handleTaskError(repo: PendingTaskRepository, task: PendingTask, err: Error): Promise<void> {
  const decision = decideDeadLetter(err.message);
  await repo.markFailed(task.id, err.message);
  if (decision.action === 'dead_letter') {
    await deadLetter(repo, task.id, decision.errorClass, err.message);
    return;
  }
  if (decision.action === 'requeue_after_fix') return;
  if (task.retry_count + 1 >= task.max_retries) {
    await deadLetter(repo, task.id, decision.errorClass, err.message);
    return;
  }
  const backoff = computeBackoff(task.retry_count + 1);
  await repo.deferForRetry(task.id, backoff.nextAttemptAt, decision.errorClass);
}

/**
 * Set the dead-letter marker — fail-soft ONLY for a missing column.
 *
 * Without the marker column there is no dead-letter at all; the row stays
 * FAILED (it is never silently re-queued) and the worker keeps running. Any
 * OTHER database error is logged and rethrown (SA4E-468 G6).
 */
async function deadLetter(
  repo: PendingTaskRepository, taskId: number, errorClass: string, error: string,
): Promise<void> {
  try {
    await repo.markTaskDeadLettered(taskId, errorClass, error);
  } catch (err) {
    if (!isMissingColumnError(err)) {
      lifecycleLogger.error({ err, taskId, errorClass }, '[task-lifecycle] dead-letter write failed');
      throw err;
    }
    // The marker column is missing — the row stays FAILED for inspection.
    lifecycleLogger.warn({ taskId, errorClass }, '[task-lifecycle] dead-letter marker column missing — row stays FAILED');
  }
}
