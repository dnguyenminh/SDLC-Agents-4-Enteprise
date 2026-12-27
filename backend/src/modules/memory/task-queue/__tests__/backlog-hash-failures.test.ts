/**
 * SA4E-468 R7 — the refusals: the HARD STOP + the REAL unique violation.
 *
 * Traces (TDD §7.4.3):
 *   - F‑m13 — a group with more than 2 live rows is a HARD STOP: the new code
 *     `KB_BACKLOG_DUPLICATE_RESOLUTION_PENDING`, exit code 2 at the CLI, the
 *     group ids are reported and the pass is rolled back (ZERO writes);
 *   - F‑m4 — a REAL unique violation (`23505` on PostgreSQL) is mapped to the
 *     SAME code and the pass is rolled back — the violation is NEVER swallowed.
 *
 * REAL SQL against an in-memory SQLite — the partial unique index
 * `idx_pending_tasks_dedupe` is created for real, so the violation is REAL.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import type { SqliteAdapter } from '../../../../database/adapters/SqliteAdapter.js';
import type { DatabaseAdapter } from '../../../../database/adapters/DatabaseAdapter.js';
import { runBacklogHash } from '../backlog-hash-runner.js';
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

describe('the HARD STOP — a group with more than 2 live rows (F-m13)', () => {
  it('REFUSES with the new code and rolls the pass back — ZERO writes', async () => {
    await insertLive(db, 1, 100, PAYLOAD_A);
    await insertLive(db, 2, 100, PAYLOAD_A);
    await insertLive(db, 3, 100, PAYLOAD_A);
    const before = await rowCountOf(db);

    await expect(runBacklogHash(adapter, { projectScope: 'proj-A' }))
      .rejects.toMatchObject({ code: 'KB_BACKLOG_DUPLICATE_RESOLUTION_PENDING' });

    expect(await rowCountOf(db)).toBe(before);
    expect((await rowOf(db, 2)).status).toBe(TaskStatus.PENDING);
    expect((await rowOf(db, 2)).error_class).toBeNull();
  });

  it('reports the row ids of the hard-stopped group', async () => {
    await insertLive(db, 1, 100, PAYLOAD_A);
    await insertLive(db, 2, 100, PAYLOAD_A);
    await insertLive(db, 3, 100, PAYLOAD_A);

    const error = await runBacklogHash(adapter, { projectScope: 'proj-A' }).catch((err) => err);

    expect(error.code).toBe('KB_BACKLOG_DUPLICATE_RESOLUTION_PENDING');
    expect(error.message).toContain('1+2+3');
    expect(error.details.hardStopGroups[0].rowIds).toEqual([1, 2, 3]);
  });
});

describe('the REAL unique violation — the 23505 mapping (F-m4)', () => {
  it('maps the violation to the new code and rolls the pass back', async () => {
    // Row 3 already carries the hash of row 1 (written by another path) and
    // belongs to a group that is OVER the budget ⇒ its hash is NOT rewritten
    // ⇒ the backfill of row 1 hits the partial unique index for real.
    await insertLive(db, 1, 100, PAYLOAD_A);
    await insertLive(db, 2, 100, PAYLOAD_A);
    await insertLive(db, 3, 100, PAYLOAD_B, 'CODE_ENRICHMENT', 'proj-A', computeContentHash(JSON.parse(PAYLOAD_A)));
    await insertLive(db, 4, 100, PAYLOAD_B);
    const before = await rowCountOf(db);

    const error = await runBacklogHash(adapter, { projectScope: 'proj-A', limit: 1 }).catch((err) => err);

    expect(error.code).toBe('KB_BACKLOG_DUPLICATE_RESOLUTION_PENDING');
    expect(error.details.driverCode).toBeTruthy();
    expect(await rowCountOf(db)).toBe(before);
    expect((await rowOf(db, 2)).status).toBe(TaskStatus.PENDING);
  });
});
