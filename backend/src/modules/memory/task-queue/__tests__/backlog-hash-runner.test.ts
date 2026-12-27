/**
 * SA4E-468 R7 — the batch itself: resolve duplicate-live → backfill the hash.
 *
 * Traces (TDD §7.4):
 *   - R7‑1 — the survivor is the row with the SMALLER id;
 *   - R7‑2 — the other row is moved to FAILED with `error_class =
 *     'duplicate_live'` + `dead_lettered_at` + a `duplicate_live`-prefixed
 *     `error` — and the row is NEVER deleted;
 *   - R7‑4 — the row count of `pending_tasks` is invariant;
 *   - R7‑6 — the self-resolving pairs are NOT touched;
 *   - R7‑7 — the resolution is IDEMPOTENT;
 *   - the PLAN is READ-ONLY — zero writes;
 *   - the bound of one pass is the number of duplicate GROUPS resolved.
 *
 * REAL SQL against an in-memory SQLite — the partial unique index
 * `idx_pending_tasks_dedupe` is created for real.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import type { SqliteAdapter } from '../../../../database/adapters/SqliteAdapter.js';
import type { DatabaseAdapter } from '../../../../database/adapters/DatabaseAdapter.js';
import { planBacklogHash, runBacklogHash } from '../backlog-hash-runner.js';
import { decideDeadLetter } from '../dead-letter.js';
import { computeContentHash } from '../content-hash.js';
import { TaskStatus } from '../models.js';
import {
  PAYLOAD_A, PAYLOAD_B, createHashFixture, insertLive, rowCountOf, rowOf,
} from './backlog-hash-fixture.js';

let db: SqliteAdapter;
let adapter: DatabaseAdapter;

beforeEach(async () => {
  const fixture = await createHashFixture();
  db = fixture.db;
  adapter = fixture.adapter;
});

describe('planBacklogHash — the READ-ONLY plan', () => {
  it('writes NOTHING — the rows keep their status and their empty hash', async () => {
    await insertLive(db, 1, 100, PAYLOAD_A);
    await insertLive(db, 2, 100, PAYLOAD_A);
    const before = await rowCountOf(db);

    const report = await planBacklogHash(adapter, { projectScope: 'proj-A' });

    expect(report.mode).toBe('PLAN');
    expect(report.requeued).toBe(0);
    expect(report.resolvedDuplicates).toBe(1);
    expect(report.duplicateGroups).toBe(1);
    expect(await rowCountOf(db)).toBe(before);
    expect((await rowOf(db, 2)).status).toBe(TaskStatus.PENDING);
    expect((await rowOf(db, 1)).content_hash).toBe('');
  });

  it('reports the CANONICAL groups — the column is never the grouping key', async () => {
    await insertLive(db, 1, 100, PAYLOAD_A);
    await insertLive(db, 2, 100, PAYLOAD_A);
    await insertLive(db, 3, 100, PAYLOAD_B);

    const report = await planBacklogHash(adapter, { projectScope: 'proj-A' });

    expect(report.liveRows).toBe(3);
    expect(report.canonicalGroups).toBe(2);
    expect(report.duplicateGroups).toBe(1);
    expect(report.multiRowEntryGroups).toBe(1);
    expect(report.selfResolvingPairs).toBe(0);
  });

  it('never crosses the project or the task-type boundary', async () => {
    await insertLive(db, 1, 100, PAYLOAD_A, 'CODE_ENRICHMENT', 'proj-A');
    await insertLive(db, 2, 100, PAYLOAD_A, 'CODE_ENRICHMENT', 'proj-B');
    await insertLive(db, 3, 100, PAYLOAD_A, 'VECTOR_EMBEDDING', 'proj-A');

    const report = await planBacklogHash(adapter, { projectScope: 'proj-A' });

    expect(report.liveRows).toBe(1);
    expect(report.duplicateGroups).toBe(0);
  });
});

describe('runBacklogHash — the resolution (R7-1, R7-2, R7-4)', () => {
  it('keeps the SMALLER id and moves the other row to FAILED', async () => {
    await insertLive(db, 1, 100, PAYLOAD_A);
    await insertLive(db, 2, 100, PAYLOAD_A);
    const before = await rowCountOf(db);

    const report = await runBacklogHash(adapter, { projectScope: 'proj-A' });

    expect(report.mode).toBe('APPLY');
    expect(report.resolvedDuplicates).toBe(1);
    expect(report.groupsResolved[0]).toMatchObject({ survivorId: 1, movedId: 2 });
    expect((await rowOf(db, 1)).status).toBe(TaskStatus.PENDING);
    expect((await rowOf(db, 2)).status).toBe(TaskStatus.FAILED);
    expect(await rowCountOf(db)).toBe(before);
  });

  it('writes the dead-letter shape — the class, the marker and the error text', async () => {
    await insertLive(db, 1, 100, PAYLOAD_A);
    await insertLive(db, 2, 100, PAYLOAD_A);

    await runBacklogHash(adapter, { projectScope: 'proj-A' });

    const moved = await rowOf(db, 2);
    expect(moved.error_class).toBe('duplicate_live');
    expect(moved.dead_lettered_at).toBeTruthy();
    expect(moved.completed_at).toBeNull();
    expect(moved.started_at).toBeNull();
    expect(String(moved.error).startsWith('duplicate_live')).toBe(true);
  });

  it('classifies the moved row as duplicate_live when the report reads it back', async () => {
    await insertLive(db, 1, 100, PAYLOAD_A);
    await insertLive(db, 2, 100, PAYLOAD_A);

    const report = await runBacklogHash(adapter, { projectScope: 'proj-A' });

    expect(report.failedByClass.duplicate_live).toBe(1);
    expect(decideDeadLetter(String((await rowOf(db, 2)).error))).toMatchObject({
      errorClass: 'duplicate_live', action: 'dead_letter', terminal: true,
    });
  });

  it('backfills the hash of the surviving live rows — recipe A', async () => {
    await insertLive(db, 1, 100, PAYLOAD_A);
    await insertLive(db, 2, 100, PAYLOAD_A);
    await insertLive(db, 3, 200, PAYLOAD_B);

    const report = await runBacklogHash(adapter, { projectScope: 'proj-A' });

    expect(report.hashedRows).toBe(2);
    expect((await rowOf(db, 1)).content_hash).toBe(computeContentHash(JSON.parse(PAYLOAD_A)));
    expect((await rowOf(db, 3)).content_hash).toBe(computeContentHash(JSON.parse(PAYLOAD_B)));
    expect(report.liveRowsWithoutHash).toBe(0);
  });

  it('is IDEMPOTENT — a second run resolves nothing (R7-7)', async () => {
    await insertLive(db, 1, 100, PAYLOAD_A);
    await insertLive(db, 2, 100, PAYLOAD_A);

    await runBacklogHash(adapter, { projectScope: 'proj-A' });
    const second = await runBacklogHash(adapter, { projectScope: 'proj-A' });

    expect(second.resolvedDuplicates).toBe(0);
    expect(second.duplicateGroups).toBe(0);
    expect(second.duplicateLiveTasks).toBe(0);
  });

  it('does NOT touch the self-resolving pair (R7-6)', async () => {
    await insertLive(db, 1, 658491, PAYLOAD_A, 'TAG_ENRICHMENT');
    await insertLive(db, 2, 658491, PAYLOAD_B, 'TAG_ENRICHMENT');

    const report = await runBacklogHash(adapter, { projectScope: 'proj-A' });

    expect(report.selfResolvingPairs).toBe(1);
    expect(report.resolvedDuplicates).toBe(0);
    expect((await rowOf(db, 1)).status).toBe(TaskStatus.PENDING);
    expect((await rowOf(db, 2)).status).toBe(TaskStatus.PENDING);
  });
});

describe('the bound of one pass — KB_BACKLOG_LIMIT (D16/D17)', () => {
  it('caps the number of resolved GROUPS and REPORTS the cut', async () => {
    await insertLive(db, 1, 100, PAYLOAD_A);
    await insertLive(db, 2, 100, PAYLOAD_A);
    await insertLive(db, 3, 200, PAYLOAD_A);
    await insertLive(db, 4, 200, PAYLOAD_A);

    const report = await runBacklogHash(adapter, { projectScope: 'proj-A', limit: 1 });

    expect(report.resolvedDuplicates).toBe(1);
    expect(report.remainingDuplicateGroups).toBe(1);
    expect(report.budgetExhausted).toBe(true);
    expect(report.nextAttemptRequired).toBe(true);
    expect(report.passes[0].budgetExhausted).toBe(true);
  });

  it('does NOT report a cut when everything fits in the budget', async () => {
    await insertLive(db, 1, 100, PAYLOAD_A);
    await insertLive(db, 2, 100, PAYLOAD_A);

    const report = await runBacklogHash(adapter, { projectScope: 'proj-A', limit: 10 });

    expect(report.budgetExhausted).toBe(false);
    expect(report.nextAttemptRequired).toBe(false);
    expect(report.remainingDuplicateGroups).toBe(0);
  });
});
