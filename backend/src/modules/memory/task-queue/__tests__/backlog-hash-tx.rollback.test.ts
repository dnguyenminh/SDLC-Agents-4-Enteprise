/**
 * SA4E-468 R7.1 (D33) — the transaction that is ALWAYS rolled back.
 *
 * The probe of the R7 batch writes inside a transaction as a PROBE ⇒ that
 * transaction must NEVER commit — not when the index rejects the write and not
 * when it does not (D33: the old probe re-threw only on a real violation ⇒ the
 * "no violation" path COMMITTED its probe write).
 *
 * REAL SQL against an in-memory SQLite + a fake client-scoped adapter that
 * mimics the PostgreSQL contract (`transactionAsync` COMMITS a successful
 * callback).
 */
import { describe, it, expect, beforeEach } from 'vitest';
import type { SqliteAdapter } from '../../../../database/adapters/SqliteAdapter.js';
import type { DatabaseAdapter } from '../../../../database/adapters/DatabaseAdapter.js';
import { runRolledBackTransaction } from '../backlog-hash-tx.js';
import { PAYLOAD_A, createHashFixture, insertLive } from './backlog-hash-fixture.js';

let db: SqliteAdapter;
let adapter: DatabaseAdapter;

/** The state of the fake client-scoped adapter. */
interface ClientState {
  committed: boolean;
  rolledBack: boolean;
}

/** A fake client-scoped adapter — the PostgreSQL contract (COMMIT on success). */
function clientAdapter(inner: DatabaseAdapter): { adapter: DatabaseAdapter; state: ClientState } {
  const state: ClientState = { committed: false, rolledBack: false };
  const proxy = new Proxy(inner, {
    get(target, prop) {
      if (prop === 'getEngine') return () => 'postgresql';
      if (prop === 'transactionAsync') {
        // The PostgreSQL contract: BEGIN → COMMIT on success, ROLLBACK on error.
        return async (fn: () => Promise<unknown>) => {
          const exec = (target as unknown as Record<string, (s: string) => Promise<void>>).execAsync;
          await exec.call(target, 'BEGIN');
          try {
            const result = await fn();
            await exec.call(target, 'COMMIT');
            state.committed = true;
            return result;
          } catch (err) {
            await exec.call(target, 'ROLLBACK').catch(() => undefined);
            state.rolledBack = true;
            throw err;
          }
        };
      }
      const value = (target as unknown as Record<string, unknown>)[prop];
      return typeof value === 'function' ? value.bind(target) : value;
    },
  });
  return { adapter: proxy as DatabaseAdapter, state };
}

/** The hash of the row 1 — the invariant of "ZERO write". */
async function hashOfRowOne(): Promise<string | null> {
  const row = await adapter.getAsync<{ content_hash: string | null }>(
    'SELECT content_hash FROM pending_tasks WHERE id = 1',
  );
  return row?.content_hash ?? null;
}

beforeEach(async () => {
  const fixture = await createHashFixture();
  db = fixture.db;
  adapter = fixture.adapter;
});

describe('SA4E-468 R7.1 (D33) — the transaction is ALWAYS rolled back', () => {
  it('rolls back even when the callback completes WITHOUT an error', async () => {
    await insertLive(db, 1, 100, PAYLOAD_A);

    const outcome = await runRolledBackTransaction(adapter, async () => {
      await adapter.runAsync('UPDATE pending_tasks SET content_hash = ? WHERE id = ?', ['HASH', 1]);
      return 'done';
    });

    expect(outcome.rolledBack).toBe(true);
    expect(outcome.error).toBeNull();
    expect(outcome.value).toBe('done');
    expect(await hashOfRowOne()).toBe('');
  });

  it('keeps the error of the callback AND rolls back', async () => {
    await insertLive(db, 1, 100, PAYLOAD_A);

    const outcome = await runRolledBackTransaction(adapter, async () => {
      await adapter.runAsync('UPDATE pending_tasks SET content_hash = ? WHERE id = ?', ['HASH', 1]);
      throw new Error('the unique index rejected the write');
    });

    expect(outcome.rolledBack).toBe(true);
    expect((outcome.error as Error).message).toContain('unique index');
    expect(await hashOfRowOne()).toBe('');
  });

  it('NEVER commits on a client-scoped adapter (the PostgreSQL path)', async () => {
    await insertLive(db, 1, 100, PAYLOAD_A);
    const { adapter: client, state } = clientAdapter(adapter);

    const outcome = await runRolledBackTransaction(client, async () => {
      await client.runAsync('UPDATE pending_tasks SET content_hash = ? WHERE id = ?', ['HASH', 1]);
    });

    expect(outcome.rolledBack).toBe(true);
    expect(state.committed).toBe(false);
    expect(state.rolledBack).toBe(true);
    expect(await hashOfRowOne()).toBe('');
  });
});
