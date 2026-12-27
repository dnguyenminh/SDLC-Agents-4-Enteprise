/**
 * SA4E-479 — read-only job partitioning for the Admin Migrations Console
 * (Delta 2): active (in-flight) vs recent (finished) jobs. Pure reads through
 * JobStore — no write path touched, no SQL outside JobStore.
 */
import { JOB_STATES, type JobRecord, type JobState } from '../models/JobRecord.js';
import { JobStore } from './JobStore.js';

/** Terminal job states — the job lifecycle is over (TDD 9). */
export const TERMINAL_JOB_STATES: readonly JobState[] = ['succeeded', 'failed', 'cancelled', 'interrupted'];

/** In-flight states, derived from JOB_STATES so the two stay consistent. */
export const ACTIVE_JOB_STATES: readonly JobState[] =
  JOB_STATES.filter((state) => !TERMINAL_JOB_STATES.includes(state));

/** Default number of recent finished jobs returned to the console. */
export const RECENT_JOBS_LIMIT = 10;

/** The two partitions the console list shows. */
export interface JobPartitions {
  readonly active: JobRecord[];
  readonly recent: JobRecord[];
}

/** Jobs still in flight (queued/running), newest start first. */
export async function activeJobs(store: JobStore): Promise<JobRecord[]> {
  return store.listBy(ACTIVE_JOB_STATES, 'started_at');
}

/** The last `limit` finished jobs, newest end first. */
export async function recentJobs(store: JobStore, limit: number = RECENT_JOBS_LIMIT): Promise<JobRecord[]> {
  return store.listBy(TERMINAL_JOB_STATES, 'ended_at', limit);
}

/** Both partitions in one probe — the shape of the list response `jobs` field. */
export async function jobPartitions(
  store: JobStore, limit: number = RECENT_JOBS_LIMIT,
): Promise<JobPartitions> {
  return { active: await activeJobs(store), recent: await recentJobs(store, limit) };
}