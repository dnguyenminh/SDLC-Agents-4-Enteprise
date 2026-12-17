/**
 * SA4E-468 — the shared dead-letter WRITE contract (TDD §7.3, hotspot H-3).
 *
 * Traces: TDD §7.3.1 (status stays FAILED / the row is RETAINED /
 * `dead_lettered_at` is the marker), TDD §7.3.2 (`markDeadLettered` is the
 * SINGLE source of truth — SA4E-467 imports it).
 *
 * REAL SQL against an in-memory SQLite — the fixture is shared with
 * `dead-letter.test.ts` (the pure decision).
 */
import { describe, it, expect, beforeEach } from 'vitest';
import type { SqliteAdapter } from '../../../../database/adapters/SqliteAdapter.js';
import type { DatabaseAdapter } from '../../../../database/adapters/DatabaseAdapter.js';
import { markDeadLettered } from '../dead-letter.js';
import { TaskStatus } from '../models.js';
import { createDeadLetterDb, insertTask, readTask } from './dead-letter-fixture.js';

let db: SqliteAdapter;
let adapter: DatabaseAdapter;

beforeEach(async () => {
  const fixture = await createDeadLetterDb({ backlog: true });
  db = fixture.db;
  adapter = fixture.adapter;
});

describe('markDeadLettered — the shared write contract (TDD §7.3.2, H-3)', () => {
  it('RETAINS the row, keeps status FAILED and sets dead_lettered_at', async () => {
    await insertTask(db, 1, TaskStatus.FAILED, 'symbol_not_found: 999');

    await markDeadLettered(adapter, 1, 'symbol_not_found', 'symbol_not_found: 999');

    const row = await readTask(db, 1);
    expect(row).toBeDefined();
    expect(row.status).toBe(TaskStatus.FAILED);
    expect(row.dead_lettered_at).toBeTruthy();
    expect(row.error).toBe('symbol_not_found: 999');
    expect(row.error_class).toBe('symbol_not_found');
  });

  it('never DELETEs the row — the count is unchanged', async () => {
    await insertTask(db, 1, TaskStatus.FAILED, 'symbol_not_found: 999');
    const before = await db.get(`SELECT COUNT(*) AS c FROM pending_tasks`);

    await markDeadLettered(adapter, 1, 'symbol_not_found', 'symbol_not_found: 999');

    expect(await db.get(`SELECT COUNT(*) AS c FROM pending_tasks`)).toEqual(before);
  });

  it('keeps a non-FAILED task on the FAILED status (no 5th TaskStatus is introduced)', async () => {
    await insertTask(db, 7, TaskStatus.PROCESSING, null);

    await markDeadLettered(adapter, 7, 'symbol_not_found', 'symbol_not_found: 999');

    expect((await readTask(db, 7)).status).toBe(TaskStatus.FAILED);
    expect(Object.values(TaskStatus)).toEqual(['PENDING', 'PROCESSING', 'COMPLETED', 'FAILED']);
  });

  it('clears next_attempt_at so the backoff gate never re-queues the task', async () => {
    await insertTask(db, 1, TaskStatus.FAILED, 'symbol_not_found: 999');
    await db.run(`UPDATE pending_tasks SET next_attempt_at = '2099-01-01T00:00:00Z' WHERE id = ?`, [1]);
    expect((await readTask(db, 1)).next_attempt_at).toBeTruthy();

    await markDeadLettered(adapter, 1, 'symbol_not_found', 'symbol_not_found: 999');

    expect((await readTask(db, 1)).next_attempt_at).toBeNull();
  });

  it('works on the pre-009 schema — the marker is written even without error_class', async () => {
    const fixture = await createDeadLetterDb();
    await insertTask(fixture.db, 3, TaskStatus.FAILED, 'budget_error: max_reduce_rounds');

    await markDeadLettered(fixture.adapter, 3, 'budget', 'budget_error: max_reduce_rounds');

    const row = await readTask(fixture.db, 3);
    expect(row.status).toBe(TaskStatus.FAILED);
    expect(row.dead_lettered_at).toBeTruthy();
    expect(row.error).toBe('budget_error: max_reduce_rounds');
  });

  it('fails closed when the dead_lettered_at marker column is missing', async () => {
    const fixture = await createDeadLetterDb({ marker: false });
    await insertTask(fixture.db, 4, TaskStatus.FAILED, 'symbol_not_found: 999');

    await expect(markDeadLettered(fixture.adapter, 4, 'symbol_not_found', 'symbol_not_found: 999'))
      .rejects.toThrow(/dead_lettered_at is missing/);
  });

  it('leaves the other rows untouched', async () => {
    await insertTask(db, 1, TaskStatus.FAILED, 'symbol_not_found: 999');
    await insertTask(db, 2, TaskStatus.PENDING, null);

    await markDeadLettered(adapter, 1, 'symbol_not_found', 'symbol_not_found: 999');

    const other = await readTask(db, 2);
    expect(other.status).toBe(TaskStatus.PENDING);
    expect(other.dead_lettered_at).toBeNull();
  });
});
