/**
 * SA4E-445 — DurableJobRunner: executes batch items from a persisted
 * DurableJobRecord with a per-item checkpoint, cooperative pause/cancel
 * (AbortSignal) and a strict resume at `job.cursor`.
 *
 * State machine (backend `migrations/console/jobs` pattern): queued → running
 * → completed | failed | cancelled, plus `paused` for the file world. The
 * runner checkpoints to disk after EVERY item, so a reload/stop resumes
 * strictly at the cursor and never re-runs a processed item. Per-item handler
 * errors are recorded (`errors[]`) and the run continues; unexpected internal
 * errors persist `failed` and rethrow — never silently swallowed.
 */
import { randomUUID } from 'node:crypto';
import { debugError } from '../../debug-logger.js';
import type { DurableJobHandler, DurableJobRecord, DurableJobStartRequest } from './models/durable-job.js';
import { durableErrorReason, newDurableJobRecord } from './models/durable-job.js';
import type { DurableJobStore } from './durable-job-store.js';

/** Items processed per batch (each item is still checkpointed individually). */
const DEFAULT_BATCH_SIZE = 10;

/** One running job — the interrupt surface of pause/cancel. */
interface RunningJob {
  readonly controller: AbortController;
  /** The status the loop persists when it observes the abort. */
  intent: 'paused' | 'cancelled';
}

/** Runner options. */
export interface DurableJobRunnerOptions {
  /** Items per batch (default 10). */
  batchSize?: number;
  /**
   * Auto-pause after this many consecutive per-item failures (0 = disabled).
   * Prevents hammering a dead MCP bridge / missing tool across thousands of items.
   */
  maxConsecutiveFailures?: number;
}

/** The durable batch runner (one store per workspace; jobs may interleave). */
export class DurableJobRunner {
  private readonly running = new Map<string, RunningJob>();

  constructor(
    private readonly store: DurableJobStore,
    private readonly options: DurableJobRunnerOptions = {},
  ) {}

  /** Creates + runs a new job until it completes, pauses, or is cancelled. */
  async start<T>(req: DurableJobStartRequest<T>, handler: DurableJobHandler<T>): Promise<DurableJobRecord<T>> {
    const id = req.id ?? randomUUID();
    const record = newDurableJobRecord(req, id);
    await this.store.create(record);
    return this.run(record, handler);
  }

  /** Resumes a persisted job strictly at `job.cursor` (processed items never re-run). */
  async resume<T>(jobId: string, handler: DurableJobHandler<T>): Promise<DurableJobRecord<T>> {
    const record = await this.store.get<T>(jobId);
    if (!record) throw new Error(`durable job '${jobId}' not found`);
    if (record.status === 'completed') throw new Error(`durable job '${jobId}' is already completed`);
    return this.run(record, handler);
  }

  /** Cooperative pause — the loop stops at the next item boundary with the exact cursor saved. */
  pause(jobId: string): void {
    this.interrupt(jobId, 'paused');
  }

  /** Cooperative cancel — same mechanics, terminal status 'cancelled'. */
  cancel(jobId: string): void {
    this.interrupt(jobId, 'cancelled');
  }

  /** True while a job with this id is running. */
  isRunning(jobId: string): boolean {
    return this.running.has(jobId);
  }

  private interrupt(jobId: string, intent: 'paused' | 'cancelled'): void {
    const job = this.running.get(jobId);
    if (!job) throw new Error(`durable job '${jobId}' is not running`);
    job.intent = intent;
    job.controller.abort();
  }

  private async run<T>(record: DurableJobRecord<T>, handler: DurableJobHandler<T>): Promise<DurableJobRecord<T>> {
    const controller = new AbortController();
    const job: RunningJob = { controller, intent: 'cancelled' };
    this.running.set(record.id, job);
    try {
      record.status = 'running';
      record.updatedAt = new Date().toISOString();
      await this.store.save(record);
      const batchSize = Math.max(1, this.options.batchSize ?? DEFAULT_BATCH_SIZE);
      const maxConsec = Math.max(0, this.options.maxConsecutiveFailures ?? 0);
      let consecutiveFailures = 0;
      let circuitBroken = false;
      while (record.cursor < record.total && !controller.signal.aborted && !circuitBroken) {
        const batchEnd = Math.min(record.cursor + batchSize, record.total);
        while (record.cursor < batchEnd && !controller.signal.aborted && !circuitBroken) {
          const prevFailed = record.failed;
          const consumed = await this.processItem(record, handler, controller.signal);
          // Not consumed = the abort hit mid-handler: the cursor stays on the
          // UNprocessed item so resume re-runs exactly it (never skips it).
          if (!consumed) break;
          consecutiveFailures = record.failed > prevFailed ? consecutiveFailures + 1 : 0;
          record.cursor += 1;
          record.updatedAt = new Date().toISOString();
          await this.store.save(record); // per-item checkpoint
          if (maxConsec > 0 && consecutiveFailures >= maxConsec && record.cursor < record.total) {
            circuitBroken = true;
            debugError(
              `[durable-job] circuit breaker paused '${record.id}' at ${record.cursor}/${record.total} after ${consecutiveFailures} consecutive failures`,
              new Error(record.errors[record.errors.length - 1]?.reason ?? 'consecutive failures'),
            );
          }
        }
      }
      record.status = circuitBroken ? 'paused' : (controller.signal.aborted ? job.intent : 'completed');
      record.updatedAt = new Date().toISOString();
      await this.store.save(record);
      return record;
    } catch (err) {
      // Unexpected internal failure: persist 'failed' (best effort) + rethrow.
      record.status = 'failed';
      record.updatedAt = new Date().toISOString();
      try { await this.store.save(record); } catch { /* disk gone — nothing left to do */ }
      throw err;
    } finally {
      this.running.delete(record.id);
    }
  }

  /** Processes one item; false = the abort interrupted it (cursor must NOT advance). */
  private async processItem<T>(
    record: DurableJobRecord<T>, handler: DurableJobHandler<T>, signal: AbortSignal,
  ): Promise<boolean> {
    const index = record.cursor;
    const item = record.items[index];
    try {
      const raced = await raceWithAbort(() => handler(item, index, signal), signal);
      if (raced.aborted) return false;
      if (raced.value === 'skipped') record.skipped += 1;
      else record.succeeded += 1;
      return true;
    } catch (err) {
      if (signal.aborted) return false; // interrupted — leave the item for resume
      record.failed += 1;
      record.errors.push({ index, item, reason: durableErrorReason(err) });
      debugError(`[durable-job] item ${index} of '${record.id}' failed`, err as Error);
      return true; // consumed (recorded failure — resume moves past it)
    }
  }
}

/** Races a handler against AbortSignal so Pause/Cancel respond immediately even if a bridge call hangs. */
function raceWithAbort<R>(run: () => Promise<R> | R, signal: AbortSignal): Promise<{ aborted: true } | { aborted: false; value: R }> {
  if (signal.aborted) return Promise.resolve({ aborted: true });
  return new Promise((resolve, reject) => {
    let settled = false;
    let p: Promise<R> | undefined;
    const onAbort = () => {
      // Yield one tick so a handler that triggered pause/cancel synchronously and returned still counts.
      setTimeout(() => { if (!settled) { settled = true; p?.catch(() => {}); resolve({ aborted: true }); } }, 0);
    };
    signal.addEventListener('abort', onAbort, { once: true });
    p = Promise.resolve().then(run);
    p.then(
      (value) => { if (!settled) { settled = true; signal.removeEventListener('abort', onAbort); resolve({ aborted: false, value }); } },
      (e) => { if (!settled) { settled = true; signal.removeEventListener('abort', onAbort); reject(e); } },
    );
  });
}
