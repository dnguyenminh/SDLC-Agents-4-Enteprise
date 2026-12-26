/**
 * SA4E-479 — JobLock: the single job lock of the console (TDD D5) = in-process mutex plus a
 * PostgreSQL advisory try-lock on the job's dedicated connection (multi-instance safe).
 * SQLite has a single writer, so the mutex suffices there.
 */
import { ConsoleError } from '../models/ConsoleError.js';
import type { PgQueryClient } from '../models/ExecutorContract.js';

/** Advisory-lock key of the console (distinct from the vector key `sa4e_kb_vector_migration`). */
export const MIGRATION_CONSOLE_LOCK_KEY = 'sa4e_migration_console';

/** A held lock; `release()` is idempotent. */
export interface LockHandle {
  readonly jobId: string;
  release(): Promise<void>;
}

/** Mutex + advisory lock. */
export class JobLock {
  private holder: string | null = null;

  /** True while a job holds the lock in this process. */
  isHeld(): boolean {
    return this.holder !== null;
  }

  /** The job id holding the lock, if any. */
  heldBy(): string | null {
    return this.holder;
  }

  /** Take the mutex synchronously (no await before the check). @throws ConsoleError JOB_RUNNING */
  private holdMutex(jobId: string): void {
    if (this.holder !== null) throw new ConsoleError('JOB_RUNNING', 'another migration job is running', { jobId: this.holder });
    this.holder = jobId;
  }

  /** Try the advisory lock; another server instance holding it = JOB_RUNNING. */
  private async holdAdvisory(client: PgQueryClient): Promise<void> {
    const res = await client.query('SELECT pg_try_advisory_lock(hashtext($1)) AS locked', [MIGRATION_CONSOLE_LOCK_KEY]);
    if (!res.rows[0]?.locked) throw new ConsoleError('JOB_RUNNING', 'another server instance runs a migration job');
  }

  /** Acquire for a job. @param client dedicated pg connection, null on SQLite @throws ConsoleError JOB_RUNNING */
  async acquire(jobId: string, client: PgQueryClient | null): Promise<LockHandle> {
    this.holdMutex(jobId);
    try {
      if (client) await this.holdAdvisory(client);
    } catch (err) {
      this.holder = null;
      throw err;
    }
    return this.handle(jobId, client);
  }

  /** Build the release handle (advisory unlock first, mutex always freed). */
  private handle(jobId: string, client: PgQueryClient | null): LockHandle {
    let released = false;
    return {
      jobId,
      release: async () => {
        if (released) return;
        released = true;
        try {
          if (client) await client.query('SELECT pg_advisory_unlock(hashtext($1))', [MIGRATION_CONSOLE_LOCK_KEY]);
        } finally {
          if (this.holder === jobId) this.holder = null;
        }
      },
    };
  }
}
