/**
 * SA4E-479 Delta 2 — active/recent job partitioning on bare in-memory SQLite:
 * every JOB_STATES state is seeded and the active vs recent split, ordering
 * and the recent cap are asserted. Throw-away DB only — never sa4e_db.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { SqliteAdapter } from '../../../../../../database/adapters/SqliteAdapter.js';
import { JOB_STATES, type JobState } from '../../models/JobRecord.js';
import { ensureConsoleSchema } from '../../schema/ConsoleSchemaBootstrap.js';
import { JobStore } from '../JobStore.js';
import {
  ACTIVE_JOB_STATES, RECENT_JOBS_LIMIT, TERMINAL_JOB_STATES,
  activeJobs, jobPartitions, recentJobs,
} from '../JobQueries.js';

/** The invariant job fields shared by every seeded row. */
const BASE = {
  migrationId: 'm009-backlog-schema' as const, kind: 'apply' as const, planHash: null,
  databaseName: 'sqlite', userId: 'u1', backupId: null, progressDone: null,
  progressTotal: null, logTail: '', errorCode: null,
};

describe('JobQueries (SQLite, in-memory)', () => {
  let db: SqliteAdapter;
  let store: JobStore;
  beforeEach(async () => {
    db = new SqliteAdapter(':memory:');
    await db.connect();
    await ensureConsoleSchema(db);
    store = new JobStore(db);
  });
  afterEach(async () => { await db.disconnect(); });

  /** Seed one job row with explicit timestamps. */
  async function seed(jobId: string, state: JobState, startedAt: string, endedAt: string | null): Promise<void> {
    await store.insert({ ...BASE, jobId, state, startedAt, endedAt });
  }

  it('partitions every state: queued/running active, the four terminal states recent', async () => {
    await seed('q1', 'queued', '2026-01-01T00:00:00Z', null);
    await seed('r1', 'running', '2026-01-01T01:00:00Z', null);
    await seed('s1', 'succeeded', '2026-01-01T02:00:00Z', '2026-01-01T02:10:00Z');
    await seed('f1', 'failed', '2026-01-01T03:00:00Z', '2026-01-01T03:05:00Z');
    await seed('c1', 'cancelled', '2026-01-01T04:00:00Z', '2026-01-01T04:01:00Z');
    await seed('i1', 'interrupted', '2026-01-01T05:00:00Z', '2026-01-01T05:01:00Z');
    const active = await activeJobs(store);
    expect(active.map((j) => j.jobId).sort()).toEqual(['q1', 'r1']);
    const recent = await recentJobs(store, 10);
    // ended_at DESC: i1 (05:01) > c1 (04:01) > f1 (03:05) > s1 (02:10).
    expect(recent.map((j) => j.jobId)).toEqual(['i1', 'c1', 'f1', 's1']);
  });

  it('recent is capped at the limit, newest end first', async () => {
    for (let i = 0; i < 15; i++) {
      const n = String(i).padStart(2, '0');
      await seed(`s${n}`, 'succeeded', `2026-01-01T00:00:${n}Z`, `2026-01-01T01:00:${n}Z`);
    }
    const recent = await recentJobs(store);
    expect(recent).toHaveLength(RECENT_JOBS_LIMIT);
    expect(recent.map((j) => j.jobId)).toEqual(
      ['s14', 's13', 's12', 's11', 's10', 's09', 's08', 's07', 's06', 's05'],
    );
  });

  it('jobPartitions returns both partitions in one probe', async () => {
    await seed('q1', 'queued', '2026-01-01T00:00:00Z', null);
    await seed('s1', 'succeeded', '2026-01-01T01:00:00Z', '2026-01-01T01:05:00Z');
    const partitions = await jobPartitions(store);
    expect(partitions.active.map((j) => j.jobId)).toEqual(['q1']);
    expect(partitions.recent.map((j) => j.jobId)).toEqual(['s1']);
  });

  it('an empty store yields two empty partitions', async () => {
    expect(await activeJobs(store)).toEqual([]);
    expect(await recentJobs(store)).toEqual([]);
  });

  it('the state constants cover JOB_STATES exactly once', () => {
    expect(ACTIVE_JOB_STATES).toEqual(['queued', 'running']);
    expect(TERMINAL_JOB_STATES).toEqual(['succeeded', 'failed', 'cancelled', 'interrupted']);
    const union = [...ACTIVE_JOB_STATES, ...TERMINAL_JOB_STATES].sort();
    expect(union).toEqual([...JOB_STATES].sort());
  });
});