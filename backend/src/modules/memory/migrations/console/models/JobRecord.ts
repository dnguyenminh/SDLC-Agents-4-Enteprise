/** SA4E-479 — job record persisted in `migration_jobs` (TDD section 9). */
import type { MigrationId } from './MigrationDescriptor.js';

/** Job states (FSD UC-07). */
export const JOB_STATES = [
  'queued', 'running', 'succeeded', 'failed', 'cancelled', 'interrupted',
] as const;

/** State of a job. */
export type JobState = (typeof JOB_STATES)[number];

/** Job kinds: the backup trigger runs under the same lock (TDD 8). */
export type JobKind = 'apply' | 'rollback' | 'backup';

/** A job row. */
export interface JobRecord {
  readonly jobId: string;
  readonly migrationId: MigrationId | 'backup';
  readonly kind: JobKind;
  readonly state: JobState;
  readonly planHash: string | null;
  readonly databaseName: string;
  readonly userId: string;
  readonly backupId: string | null;
  readonly progressDone: number | null;
  readonly progressTotal: number | null;
  readonly logTail: string;
  readonly errorCode: string | null;
  readonly startedAt: string | null;
  readonly endedAt: string | null;
}
