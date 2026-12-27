/**
 * SA4E-468 G6 — migration 009 FAILS when the dedupe index cannot be created
 * (it is the safety net of the create path). REAL SQL against in-memory SQLite.
 */
import { describe, it, expect } from 'vitest';
import { migrate009PendingTaskBacklog } from '../009-pending-task-backlog.js';
import { createMigrationDb } from './009-pending-task-backlog.fixtures.js';

describe('SA4E-468 migration 009 — dedupe index failure', () => {
  it('UT-M9F-01: duplicate live rows with the same hash make the migration throw', async () => {
    const { db, adapter } = await createMigrationDb();
    await db.exec(`ALTER TABLE pending_tasks ADD COLUMN content_hash TEXT NOT NULL DEFAULT ''`);
    for (const id of [1, 2]) {
      await db.run(
        `INSERT INTO pending_tasks (id, task_type, entry_id, status, payload, content_hash)
         VALUES (?, 'CODE_ENRICHMENT', 1, 'PENDING', '{}', 'dup')`, [id]);
    }
    await expect(migrate009PendingTaskBacklog(adapter, { backfill: false }))
      .rejects.toThrow(/cannot create the dedupe index/);
  });

  it('UT-M9F-02: a clean table migrates and reports the dedupe index ready', async () => {
    const { adapter } = await createMigrationDb();
    const result = await migrate009PendingTaskBacklog(adapter);
    expect(result.dedupeIndexReady).toBe(true);
  });
});
