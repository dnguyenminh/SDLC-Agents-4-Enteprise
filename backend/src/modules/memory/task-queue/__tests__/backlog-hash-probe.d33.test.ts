/**
 * SA4E-468 R7.1 (D33) — the probe: the UNCONDITIONAL rollback + the truthful
 * evidence.
 *
 * D33: the old probe re-threw only when the index REALLY rejected the write
 * ⇒ the "no violation" path COMMITTED its probe write and the report still
 * claimed `rolledBack: true` ⇒ FALSE evidence + ONE unwanted write.
 *
 * Traces (TDD §7.4.5 + SA4E-468 R7.1):
 *   - every probe transaction is ALWAYS rolled back;
 *   - `rolledBack` is MEASURED, never hardcoded;
 *   - `collisionObserved` is TRUE only for a REAL dedupe-index violation;
 *   - a group that is already resolved reports NO violation and ZERO write;
 *   - a write that survived the probe REFUSES the run (fail-closed).
 *
 * REAL SQL against an in-memory SQLite with the REAL partial unique index
 * `idx_pending_tasks_dedupe`.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import type { SqliteAdapter } from '../../../../database/adapters/SqliteAdapter.js';
import type { DatabaseAdapter } from '../../../../database/adapters/DatabaseAdapter.js';
import { probeDedupeIndex } from '../backlog-hash-probe.js';
import { isProbeLeak } from '../backlog-hash-probe-guard.js';
import { groupByCanonicalHash } from '../backlog-hash-groups.js';
import { isDedupeIndexConstraint, isDedupeIndexViolation } from '../backlog-hash-errors.js';
import { PAYLOAD_A, createHashFixture, insertLive } from './backlog-hash-fixture.js';

const SCOPE = { projectScope: 'proj-A', taskTypes: ['CODE_ENRICHMENT'] };
const PROBE_WRITE_LEAK = 'KB_BACKLOG_PROBE_WRITE_LEAK';

let db: SqliteAdapter;
let adapter: DatabaseAdapter;

/** Every row of the table — the FAILED victim is INCLUDED (the D33 check). */
async function allRows(): Promise<{ id: number; status: string; content_hash: string | null }[]> {
  return adapter.allAsync(`SELECT id, status, content_hash FROM pending_tasks ORDER BY id`);
}

/** The live rows — the input of the canonical grouping. */
async function liveRows(): Promise<Parameters<typeof groupByCanonicalHash>[0]> {
  return adapter.allAsync(
    `SELECT id, entry_id, task_type, payload, content_hash, project_id, created_at
       FROM pending_tasks WHERE status IN ('PENDING','PROCESSING') ORDER BY id`,
  );
}

/** Resolve the group: the victim (the greater id) moves to FAILED. */
async function resolveGroup(victimId: number): Promise<void> {
  await db.run(
    `UPDATE pending_tasks SET status = 'FAILED', error_class = 'duplicate_live',
            dead_lettered_at = datetime('now') WHERE id = ?`,
    [victimId],
  );
}

/** An adapter whose ROLLBACK is LOST — the write survives the probe. */
function leakyAdapter(inner: DatabaseAdapter): DatabaseAdapter {
  return new Proxy(inner, {
    get(target, prop) {
      if (prop === 'execAsync') {
        return async (sql: string) => {
          if (sql.trim().toUpperCase() === 'ROLLBACK') return;
          return (target as unknown as Record<string, (s: string) => Promise<void>>).execAsync(sql);
        };
      }
      const value = (target as unknown as Record<string, unknown>)[prop];
      return typeof value === 'function' ? value.bind(target) : value;
    },
  });
}

beforeEach(async () => {
  const fixture = await createHashFixture();
  db = fixture.db;
  adapter = fixture.adapter;
});

describe('SA4E-468 R7.1 (D33) — the probe rolls back and tells the truth', () => {
  it('reports the REAL collision of a LIVE group — the index rejected the second write', async () => {
    await insertLive(db, 1, 100, PAYLOAD_A);
    await insertLive(db, 2, 100, PAYLOAD_A);
    const group = groupByCanonicalHash(await liveRows())[0];

    const probe = await probeDedupeIndex(adapter, SCOPE, group, true);

    expect(probe.collisionObserved).toBe(true);
    expect(probe.driverCode).toMatch(/^(23505|SQLITE_CONSTRAINT)/);
    expect(probe.constraint).toBeTruthy();
    expect(isDedupeIndexConstraint(probe.constraint)).toBe(true);
    expect(probe.rolledBack).toBe(true);
    expect(probe.rowsBefore).toBe(probe.rowsAfter);
    expect(probe.liveWithoutHashBefore).toBe(probe.liveWithoutHashAfter);
    const rows = await allRows();
    expect(rows.every((row) => row.content_hash === '')).toBe(true);
  });

  it('rolls back an ALREADY RESOLVED group — NO violation and ZERO write (the D33 test)', async () => {
    await insertLive(db, 1, 100, PAYLOAD_A);
    await insertLive(db, 2, 100, PAYLOAD_A);
    const group = groupByCanonicalHash(await liveRows())[0];
    // The group is resolved: the victim is FAILED ⇒ outside the index predicate.
    await resolveGroup(2);

    const probe = await probeDedupeIndex(adapter, SCOPE, group, true);

    expect(probe.collisionObserved).toBe(false);
    expect(probe.driverCode).toBeNull();
    expect(probe.constraint).toBeNull();
    expect(probe.rolledBack).toBe(true);
    expect(probe.rowsBefore).toBe(probe.rowsAfter);
    expect(probe.liveWithoutHashBefore).toBe(probe.liveWithoutHashAfter);
    expect(probe.reason).toContain('already resolved');
    const rows = await allRows();
    expect(rows.find((row) => row.id === 2)?.content_hash).toBe('');
    expect(rows.find((row) => row.id === 1)?.content_hash).toBe('');
  });

  it('REFUSES to publish a report when a write survived the probe (fail-closed)', async () => {
    await insertLive(db, 1, 100, PAYLOAD_A);
    await insertLive(db, 2, 100, PAYLOAD_A);
    const group = groupByCanonicalHash(await liveRows())[0];
    await resolveGroup(2);

    await expect(probeDedupeIndex(leakyAdapter(adapter), SCOPE, group, true))
      .rejects.toMatchObject({ code: PROBE_WRITE_LEAK });
  });

  it('decides that a moved count or a moved hash is a leak (the pure decision)', () => {
    expect(isProbeLeak({ rows: 2, withoutHash: 1 }, { rows: 3, withoutHash: 1 }, [''], [''])).toBe(true);
    expect(isProbeLeak({ rows: 2, withoutHash: 1 }, { rows: 2, withoutHash: 0 }, [''], [''])).toBe(true);
    expect(isProbeLeak({ rows: 2, withoutHash: 1 }, { rows: 2, withoutHash: 1 }, [''], ['HASH'])).toBe(true);
    expect(isProbeLeak({ rows: 2, withoutHash: 1 }, { rows: 2, withoutHash: 1 }, [''], [''])).toBe(false);
  });

  it('recognises the PostgreSQL violation of the dedupe index (23505 + the index name)', () => {
    expect(isDedupeIndexViolation({ code: '23505', constraint: 'idx_pending_tasks_dedupe' })).toBe(true);
    expect(isDedupeIndexViolation({ code: '23505', constraint: 'another_unique_index' })).toBe(false);
    expect(isDedupeIndexViolation({ code: '22001', constraint: 'idx_pending_tasks_dedupe' })).toBe(false);
    expect(isDedupeIndexConstraint('idx_pending_tasks_dedupe')).toBe(true);
    expect(isDedupeIndexConstraint('pending_tasks.entry_id, pending_tasks.task_type, pending_tasks.content_hash')).toBe(true);
    expect(isDedupeIndexConstraint(null)).toBe(false);
  });
});
