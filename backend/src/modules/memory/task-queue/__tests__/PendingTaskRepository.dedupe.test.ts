/**
 * SA4E-468 AC-B.4 — the dedupe of `PendingTaskRepository.create()`.
 * REAL SQL against an in-memory SQLite with the 009 columns + the partial unique index.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import type { SqliteAdapter } from '../../../../database/adapters/SqliteAdapter.js';
import type { DatabaseAdapter } from '../../../../database/adapters/DatabaseAdapter.js';
import { PendingTaskRepository } from '../PendingTaskRepository.js';
import { TaskType } from '../models.js';
import { migrate009PendingTaskBacklog } from '../../migrations/009-pending-task-backlog.js';
import { createMigrationDb } from '../../migrations/__tests__/009-pending-task-backlog.fixtures.js';

let db: SqliteAdapter;
let adapter: DatabaseAdapter;

const input = (payload: Record<string, unknown>, entryId = 1) => ({
  task_type: TaskType.CODE_ENRICHMENT, entry_id: entryId, payload,
});
const count = async () =>
  Number((await db.get('SELECT COUNT(*) AS n FROM pending_tasks') as { n: number }).n);

describe('SA4E-468 PendingTaskRepository.create() dedupe', () => {
  beforeEach(async () => {
    ({ db, adapter } = await createMigrationDb());
    await db.exec('ALTER TABLE pending_tasks ADD COLUMN priority INTEGER NOT NULL DEFAULT 0');
    await migrate009PendingTaskBacklog(adapter);
  });

  it('UT-DD-01: the same (entry_id, task_type, payload) returns the SAME id and one row', async () => {
    const repo = new PendingTaskRepository(adapter);
    const first = await repo.create(input({ symbol: 'a' }));
    const second = await repo.create(input({ symbol: 'a' }));
    expect(second).toBe(first);
    expect(await count()).toBe(1);
  });

  it('UT-DD-02: a different payload creates a NEW row', async () => {
    const repo = new PendingTaskRepository(adapter);
    const first = await repo.create(input({ symbol: 'a' }));
    const other = await repo.create(input({ symbol: 'b' }));
    expect(other).not.toBe(first);
    expect(await count()).toBe(2);
  });

  it('UT-DD-03: a FAILED row does not block a new task with the same content', async () => {
    const repo = new PendingTaskRepository(adapter);
    const first = await repo.create(input({ symbol: 'a' }));
    await db.run(`UPDATE pending_tasks SET status = 'FAILED' WHERE id = ?`, [first]);
    const again = await repo.create(input({ symbol: 'a' }));
    expect(again).not.toBe(first);
  });

  it('UT-DD-04: a concurrent create (unique violation) resolves to the winner, not an error', async () => {
    const repo = new PendingTaskRepository(adapter);
    const winner = await repo.create(input({ symbol: 'a' }));
    // The racing caller: its dedupe SELECT ran BEFORE the winner committed (returns nothing once).
    let blindOnce = true;
    const racing = new Proxy(adapter, {
      get(target, prop, receiver) {
        if (prop === 'getAsync') {
          return async (sql: string, params?: unknown[]) => {
            if (blindOnce && sql.includes('FROM pending_tasks WHERE entry_id')) { blindOnce = false; return undefined; }
            return target.getAsync(sql, params);
          };
        }
        return Reflect.get(target, prop, receiver);
      },
    });
    const loser = await new PendingTaskRepository(racing as DatabaseAdapter).create(input({ symbol: 'a' }));
    expect(loser).toBe(winner);
    expect(await count()).toBe(1);
  });
});
