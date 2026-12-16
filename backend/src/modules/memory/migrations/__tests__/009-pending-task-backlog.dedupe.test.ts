/**
 * SA4E-468 — the partial unique dedupe index of the 009 migration.
 *
 * The dedupe key is `(entry_id, task_type, content_hash)` (TDD §7.1.2). The
 * index is PARTIAL (SM charter):
 *   - `content_hash <> ''` — a row whose hash could not be computed (an
 *     unparsable payload) must NEVER block another row;
 *   - `status IN ('PENDING','PROCESSING')` — a COMPLETED / FAILED row must
 *     not block a new task for the same content (the queue stays re-runnable
 *     and the SA4E-467 re-enqueue inserts a NEW row while the old one is
 *     FAILED).
 *
 * REAL SQL against an in-memory SQLite.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import type { SqliteAdapter } from '../../../../database/adapters/SqliteAdapter.js';
import type { DatabaseAdapter } from '../../../../database/adapters/DatabaseAdapter.js';
import { computeContentHash } from '../../task-queue/content-hash.js';
import { migrate009PendingTaskBacklog } from '../009-pending-task-backlog.js';
import { createMigrationDb } from './009-pending-task-backlog.fixtures.js';

let db: SqliteAdapter;
let adapter: DatabaseAdapter;

beforeEach(async () => {
  ({ db, adapter } = await createMigrationDb());
  await migrate009PendingTaskBacklog(adapter);
});

describe('the partial unique dedupe index', () => {
  it('rejects a duplicate LIVE row with the same key', async () => {
    const payload = JSON.stringify({ symbol: 'a' });
    const hash = computeContentHash({ symbol: 'a' });

    await db.run(
      `INSERT INTO pending_tasks (task_type, entry_id, status, payload, content_hash)
       VALUES ('CODE_ENRICHMENT', 1, 'PENDING', ?, ?)`,
      [payload, hash],
    );

    expect(() => db.run(
      `INSERT INTO pending_tasks (task_type, entry_id, status, payload, content_hash)
       VALUES ('CODE_ENRICHMENT', 1, 'PENDING', ?, ?)`,
      [payload, hash],
    )).toThrow(/UNIQUE constraint failed/);
  });

  it('ALLOWS a FAILED row with the same key — the queue stays re-runnable', async () => {
    const payload = JSON.stringify({ symbol: 'a' });
    const hash = computeContentHash({ symbol: 'a' });

    await db.run(
      `INSERT INTO pending_tasks (task_type, entry_id, status, payload, content_hash)
       VALUES ('CODE_ENRICHMENT', 1, 'FAILED', ?, ?)`,
      [payload, hash],
    );
    await db.run(
      `INSERT INTO pending_tasks (task_type, entry_id, status, payload, content_hash)
       VALUES ('CODE_ENRICHMENT', 1, 'PENDING', ?, ?)`,
      [payload, hash],
    );

    const count = await db.get(`SELECT COUNT(*) AS c FROM pending_tasks`) as { c: number };
    expect(count.c).toBe(2);
  });

  it('ALLOWS a row with the empty hash — an unparsable payload never blocks the queue', async () => {
    await db.run(
      `INSERT INTO pending_tasks (task_type, entry_id, status, payload, content_hash)
       VALUES ('CODE_ENRICHMENT', 1, 'PENDING', '{}', '')`,
    );
    await db.run(
      `INSERT INTO pending_tasks (task_type, entry_id, status, payload, content_hash)
       VALUES ('CODE_ENRICHMENT', 1, 'PENDING', '{}', '')`,
    );

    const count = await db.get(`SELECT COUNT(*) AS c FROM pending_tasks`) as { c: number };
    expect(count.c).toBe(2);
  });

  it('ALLOWS a different task type with the same entry + hash', async () => {
    const payload = JSON.stringify({ symbol: 'a' });
    const hash = computeContentHash({ symbol: 'a' });

    await db.run(
      `INSERT INTO pending_tasks (task_type, entry_id, status, payload, content_hash)
       VALUES ('CODE_ENRICHMENT', 1, 'PENDING', ?, ?)`,
      [payload, hash],
    );
    await db.run(
      `INSERT INTO pending_tasks (task_type, entry_id, status, payload, content_hash)
       VALUES ('TAG_ENRICHMENT', 1, 'PENDING', ?, ?)`,
      [payload, hash],
    );

    const count = await db.get(`SELECT COUNT(*) AS c FROM pending_tasks`) as { c: number };
    expect(count.c).toBe(2);
  });
});
