/**
 * SA4E-468 — the 009 backlog migration — the schema change + the backfill.
 *
 * Traces: TDD §7.1.3 (the schema change is idempotent on both engines),
 * the SM charter (the dedupe index is PARTIAL: `content_hash <> ''` AND
 * `status IN ('PENDING','PROCESSING')`), the backfill safety rule (an
 * unparsable payload keeps the empty hash and is excluded from the index).
 *
 * The test runs REAL SQL against an in-memory SQLite — the migration is
 * executed TWICE to prove the idempotency.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import type { SqliteAdapter } from '../../../../database/adapters/SqliteAdapter.js';
import type { DatabaseAdapter } from '../../../../database/adapters/DatabaseAdapter.js';
import { computeContentHash } from '../../task-queue/content-hash.js';
import {
  DEDUPE_INDEX_NAME,
  ERROR_CLASS_INDEX_NAME,
  NEXT_ATTEMPT_INDEX_NAME,
  migrate009PendingTaskBacklog,
} from '../009-pending-task-backlog.js';
import {
  columns, createMigrationDb, indexes, insertTask,
} from './009-pending-task-backlog.fixtures.js';

let db: SqliteAdapter;
let adapter: DatabaseAdapter;

beforeEach(async () => {
  ({ db, adapter } = await createMigrationDb());
});

describe('migrate009PendingTaskBacklog — the schema change', () => {
  it('adds the three backlog columns', async () => {
    const result = await migrate009PendingTaskBacklog(adapter);
    const cols = await columns(db);
    expect(cols).toContain('content_hash');
    expect(cols).toContain('next_attempt_at');
    expect(cols).toContain('error_class');
    expect(result.columnsAdded).toEqual(['content_hash', 'next_attempt_at', 'error_class']);
  });

  it('is IDEMPOTENT — a second run changes nothing', async () => {
    const first = await migrate009PendingTaskBacklog(adapter);
    const colsAfterFirst = await columns(db);
    const idxAfterFirst = await indexes(db);

    const second = await migrate009PendingTaskBacklog(adapter);

    expect(second.columnsAdded).toEqual([]);
    expect(await columns(db)).toEqual(colsAfterFirst);
    expect(await indexes(db)).toEqual(idxAfterFirst);
    expect(first.dedupeIndexReady).toBe(true);
    expect(second.dedupeIndexReady).toBe(true);
  });

  it('creates the three indexes', async () => {
    await migrate009PendingTaskBacklog(adapter);
    const idx = await indexes(db);
    expect(idx).toContain(DEDUPE_INDEX_NAME);
    expect(idx).toContain(NEXT_ATTEMPT_INDEX_NAME);
    expect(idx).toContain(ERROR_CLASS_INDEX_NAME);
  });
});

describe('migrate009PendingTaskBacklog — the content-hash backfill', () => {
  it('hashes the pre-existing CODE_ENRICHMENT rows', async () => {
    await insertTask(db, 1, 'FAILED', JSON.stringify({ symbol: 'a' }));
    await insertTask(db, 2, 'FAILED', JSON.stringify({ symbol: 'b' }));

    const result = await migrate009PendingTaskBacklog(adapter);

    expect(result.backfilled).toBe(2);
    const rows = await db.all(
      `SELECT id, content_hash FROM pending_tasks ORDER BY id`,
    ) as { id: number; content_hash: string }[];
    expect(rows[0].content_hash).toBe(computeContentHash({ symbol: 'a' }));
    expect(rows[1].content_hash).toBe(computeContentHash({ symbol: 'b' }));
  });

  it('skips an unparsable payload — the empty hash keeps it outside the index', async () => {
    await insertTask(db, 1, 'FAILED', '{not-json');

    const result = await migrate009PendingTaskBacklog(adapter);

    expect(result.backfilled).toBe(0);
    expect(result.backfillSkipped).toBe(1);
    const row = await db.get(`SELECT content_hash FROM pending_tasks WHERE id = 1`) as { content_hash: string };
    expect(row.content_hash).toBe('');
  });

  it('skips a LIVE duplicate — the unique index would reject the update', async () => {
    const payload = JSON.stringify({ symbol: 'same' });
    await insertTask(db, 1, 'PENDING', payload);
    await insertTask(db, 2, 'PENDING', payload);

    const result = await migrate009PendingTaskBacklog(adapter);

    expect(result.backfilled).toBe(1);
    expect(result.backfillSkipped).toBe(1);
  });

  it('does NOT hash the rows of another task type', async () => {
    await insertTask(db, 1, 'FAILED', JSON.stringify({ x: 1 }), 1, 'TAG_ENRICHMENT');

    await migrate009PendingTaskBacklog(adapter);

    const row = await db.get(`SELECT content_hash FROM pending_tasks WHERE id = 1`) as { content_hash: string };
    expect(row.content_hash).toBe('');
  });

  it('honours the backfill limit', async () => {
    await insertTask(db, 1, 'FAILED', JSON.stringify({ symbol: 'a' }));
    await insertTask(db, 2, 'FAILED', JSON.stringify({ symbol: 'b' }));

    const result = await migrate009PendingTaskBacklog(adapter, { backfillLimit: 1 });

    expect(result.backfilled).toBe(1);
  });
});
