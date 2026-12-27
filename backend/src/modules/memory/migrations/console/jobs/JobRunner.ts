/**
 * SA4E-479 — JobRunner: one job at a time (TDD 5 state machine queued -> running ->
 * succeeded | failed | cancelled). `start` acquires the lock, inserts the row and runs the
 * executor in the background (never awaited by the request). The lock is released in finally.
 */
import pino from 'pino';
import { ConsoleError } from '../models/ConsoleError.js';
import type { ApplyResult, JobSink } from '../models/ExecutorContract.js';
import type { JobRecord, JobState } from '../models/JobRecord.js';
import type { JobResultAuditor, JobStartRequest, OpenedContext } from '../models/JobRunnerTypes.js';
import { JobLock, type LockHandle } from './JobLock.js';
import { JobLogBuffer } from './JobLogBuffer.js';
import type { JobStore } from './JobStore.js';

const logger = pino({ name: 'migration-job-runner' });

/** One running job. */
interface Running { readonly req: JobStartRequest; readonly abort: AbortController; readonly done: Promise<void> }

/** The single-job runner. */
export class JobRunner {
  private current: Running | null = null;
  private readonly pendingAudit = new Set<string>();

  constructor(private readonly store: JobStore, private readonly lock: JobLock, private readonly auditor: JobResultAuditor) {}

  /** Start a job; resolves once it is queued. @throws ConsoleError JOB_RUNNING */
  async start(req: JobStartRequest): Promise<string> {
    if (this.lock.isHeld()) throw new ConsoleError('JOB_RUNNING', 'another migration job is running', { jobId: this.lock.heldBy() });
    const abort = new AbortController();
    const opened = await req.open(abort.signal);
    let handle: LockHandle;
    try {
      handle = await this.lock.acquire(req.jobId, opened.ctx.connection);
      await this.store.insert(this.queuedRow(req, opened));
    } catch (err) {
      await this.release(null, opened);
      throw err;
    }
    const done = this.run(req, opened, handle, abort.signal);
    this.current = { req, abort, done };
    return req.jobId;
  }

  /** Request a cooperative cancel. @throws ConsoleError NOT_CANCELLABLE */
  cancel(jobId: string): void {
    const cur = this.current;
    if (!cur || cur.req.jobId !== jobId) throw new ConsoleError('NOT_CANCELLABLE', 'the job is not running');
    if (!cur.req.descriptor.cancellable) throw new ConsoleError('NOT_CANCELLABLE', `${cur.req.descriptor.id} cannot be cancelled`);
    cur.abort.abort();
  }

  /** Wait for the running job (tests, shutdown). */
  async idle(): Promise<void> {
    await this.current?.done;
  }

  /** Job ids whose end audit failed (surfaced as `auditPending`). */
  auditPendingJobs(): string[] {
    return [...this.pendingAudit];
  }

  /** The queued row. */
  private queuedRow(req: JobStartRequest, opened: OpenedContext): JobRecord {
    return {
      jobId: req.jobId, migrationId: req.descriptor.id, kind: req.kind, state: 'queued', planHash: req.planHash,
      databaseName: opened.ctx.target.database, userId: req.actor.userId, backupId: req.backupId,
      progressDone: null, progressTotal: null, logTail: '', errorCode: null, startedAt: new Date().toISOString(), endedAt: null,
    };
  }

  /**
   * The sink: progress + redacted log. Row writes are serialised on one chain so a late
   * flush can never overwrite the final state; a failed write is logged, the job continues.
   */
  private sink(jobId: string, log: JobLogBuffer, writes: { chain: Promise<void> }): JobSink {
    const enqueue = (patch: Parameters<JobStore['update']>[1]) => {
      writes.chain = writes.chain.then(() => this.store.update(jobId, patch))
        .catch((e) => logger.error({ err: e, jobId }, 'job row update failed'));
    };
    return {
      progress: (done, total) => enqueue({ progressDone: done, progressTotal: total, ...(log.hasPending ? { logTail: log.takeTail() } : {}) }),
      log: (line) => { log.append(line); if (log.shouldFlush()) enqueue({ logTail: log.takeTail() }); },
    };
  }

  /** Run the executor (background); every end state is recorded. */
  private async run(req: JobStartRequest, opened: OpenedContext, handle: LockHandle, signal: AbortSignal): Promise<void> {
    const log = new JobLogBuffer();
    const writes = { chain: Promise.resolve() };
    let state: JobState = 'failed';
    let errorCode: string | null = null;
    try {
      await this.store.update(req.jobId, { state: 'running' });
      const result = await this.execute(req, opened, this.sink(req.jobId, log, writes), signal);
      state = result.cancelled || signal.aborted ? 'cancelled' : 'succeeded';
      log.append(`result: ${state}, ${result.changes} change(s)`);
    } catch (err) {
      errorCode = (err as { code?: string }).code ?? 'INTERNAL';
      log.append(`error ${errorCode}: ${(err as Error).message}`);
      logger.error({ err, jobId: req.jobId }, 'migration job failed');
    } finally {
      await writes.chain;
      await this.finish(req, opened, handle, { state, errorCode, logTail: log.takeTail() });
    }
  }

  /** Dispatch to apply, rollback, or backup. */
  private execute(req: JobStartRequest, opened: OpenedContext, sink: JobSink, signal: AbortSignal): Promise<ApplyResult> {
    if (req.kind === 'backup') {
      if (!req.runBackup) throw new ConsoleError('INTERNAL', 'backup job runner not configured');
      return req.runBackup(sink, signal);
    }
    if (!req.executor) throw new ConsoleError('INTERNAL', `${req.descriptor.id} executor not configured`);
    if (req.kind === 'apply') return req.executor.apply(opened.ctx, sink);
    if (!req.executor.rollbackApply) throw new ConsoleError('ROLLBACK_NOT_SUPPORTED', `${req.descriptor.id} has no rollback`);
    return req.executor.rollbackApply(opened.ctx, sink);
  }

  /** Persist the end state, release lock + connection, write the end audit. */
  private async finish(req: JobStartRequest, opened: OpenedContext, handle: LockHandle, end: { state: JobState; errorCode: string | null; logTail: string }): Promise<void> {
    try {
      await this.store.update(req.jobId, { ...end, endedAt: new Date().toISOString() });
    } catch (err) {
      logger.error({ err, jobId: req.jobId }, 'could not persist the job end state');
    } finally {
      await this.release(handle, opened).catch((e) => logger.error({ err: e, jobId: req.jobId }, 'releasing the job lock failed'));
      this.current = null;
    }
    await this.auditEnd(req, end.state);
  }

  /** Release the lock then close the connection (both always attempted). */
  private async release(handle: LockHandle | null, opened: OpenedContext): Promise<void> {
    try {
      await handle?.release();
    } finally {
      await opened.close().catch((e) => logger.error({ err: e }, 'closing the job connection failed'));
    }
  }

  /** End audit; a failure is logged and surfaced through `auditPendingJobs` (TDD 12). */
  private async auditEnd(req: JobStartRequest, result: JobState): Promise<void> {
    try {
      await this.auditor.recordResult(req.actor, { migrationId: req.descriptor.id, planHash: req.planHash, jobId: req.jobId, backupId: req.backupId, result });
    } catch (err) {
      this.pendingAudit.add(req.jobId);
      logger.error({ err, jobId: req.jobId }, 'MIGRATION_APPLY_RESULT audit failed');
    }
  }
}
