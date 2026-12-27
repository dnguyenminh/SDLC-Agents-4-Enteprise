/**
 * SA4E-468 R7 — the probe: the REAL unique violation (AC‑B.13.3).
 *
 * Traces (TDD §7.4.5):
 *   - the proof that the dedupe index really blocks a duplicate is a REAL
 *     error raised by the index — NEVER a `pg_indexes` catalogue row;
 *   - the probe runs inside a transaction and is ALWAYS rolled back;
 *   - the counts before / after the probe are IDENTICAL ⇒ ZERO write survived.
 *
 * REAL SQL against an in-memory SQLite with the REAL partial unique index
 * `idx_pending_tasks_dedupe`.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import type { SqliteAdapter } from '../../../../database/adapters/SqliteAdapter.js';
import type { DatabaseAdapter } from '../../../../database/adapters/DatabaseAdapter.js';
import { probeDedupeIndex } from '../backlog-hash-probe.js';
import { groupByCanonicalHash } from '../backlog-hash-groups.js';
import { computeContentHash } from '../content-hash.js';
import {
  PAYLOAD_A, createHashFixture, insertLive,
} from './backlog-hash-fixture.js';

const SCOPE = { projectScope: 'proj-A', taskTypes: ['CODE_ENRICHMENT'] };

let db: SqliteAdapter;
let adapter: DatabaseAdapter;

/** The live rows of the scope. */
async function liveRows(): Promise<{ id: number; entry_id: number; task_type: string; payload: string | null; content_hash: string | null; project_id: string | null; created_at: string | null }[]> {
  return adapter.allAsync(
    `SELECT id, entry_id, task_type, payload, content_hash, project_id, created_at
       FROM pending_tasks WHERE status IN ('PENDING','PROCESSING') ORDER BY id`,
  );
}

beforeEach(async () => {
  const fixture = await createHashFixture();
  db = fixture.db;
  adapter = fixture.adapter;
});

describe('the probe — the REAL unique violation (AC-B.13.3)', () => {
  it('raises the REAL violation and rolls the probe back — ZERO write survives', async () => {
    await insertLive(db, 1, 100, PAYLOAD_A);
    await insertLive(db, 2, 100, PAYLOAD_A);
    const group = groupByCanonicalHash(await liveRows())[0];

    const probe = await probeDedupeIndex(adapter, SCOPE, group, true);

    expect(probe.enabled).toBe(true);
    expect(probe.attempted).toBe(true);
    expect(probe.uniqueViolation).toBe(true);
    expect(probe.driverCode).toBeTruthy();
    expect(probe.rolledBack).toBe(true);
    expect(probe.rowsBefore).toBe(probe.rowsAfter);
    expect(probe.liveWithoutHashBefore).toBe(probe.liveWithoutHashAfter);
    const rows = await liveRows();
    expect(rows.every((row) => row.content_hash === '')).toBe(true);
  });

  it('does NOT run when the probe is OFF', async () => {
    await insertLive(db, 1, 100, PAYLOAD_A);
    await insertLive(db, 2, 100, PAYLOAD_A);
    const group = groupByCanonicalHash(await liveRows())[0];

    const probe = await probeDedupeIndex(adapter, SCOPE, group, false);

    expect(probe.enabled).toBe(false);
    expect(probe.attempted).toBe(false);
    expect(probe.reason).toContain('KB_BACKLOG_HASH_PROBE=1');
  });

  it('reports WHY it did not run when no duplicate group exists', async () => {
    await insertLive(db, 1, 100, PAYLOAD_A);
    const group = groupByCanonicalHash(await liveRows())[0];

    const probe = await probeDedupeIndex(adapter, SCOPE, group, true);

    expect(probe.attempted).toBe(false);
    expect(probe.reason).toContain('no duplicate group');
  });

  it('names the constraint the index reported', async () => {
    await insertLive(db, 1, 100, PAYLOAD_A);
    await insertLive(db, 2, 100, PAYLOAD_A);
    const group = groupByCanonicalHash(await liveRows())[0];

    const probe = await probeDedupeIndex(adapter, SCOPE, group, true);

    expect(probe.constraint).toBeTruthy();
    expect(probe.hashPrefix).toBe(computeContentHash(JSON.parse(PAYLOAD_A)).slice(0, 12));
  });

  it('rejects a COLLIDING INSERT with the real violation (TDD AC-B.13.3)', async () => {
    await insertLive(db, 1, 100, PAYLOAD_A);
    await insertLive(db, 2, 100, PAYLOAD_A);
    const group = groupByCanonicalHash(await liveRows())[0];

    const probe = await probeDedupeIndex(adapter, SCOPE, group, true);

    expect(probe.insertViolation).toBe(true);
    expect(probe.insertDriverCode).toBeTruthy();
    expect(probe.insertConstraint).toBeTruthy();
    expect(probe.insertMessage).toContain('UNIQUE constraint failed');
  });

  it('leaves NO row behind — the inserted row is rolled back', async () => {
    await insertLive(db, 1, 100, PAYLOAD_A);
    await insertLive(db, 2, 100, PAYLOAD_A);
    const group = groupByCanonicalHash(await liveRows())[0];

    const probe = await probeDedupeIndex(adapter, SCOPE, group, true);

    expect(probe.rowsBefore).toBe(probe.rowsAfter);
    const rows = await liveRows();
    expect(rows).toHaveLength(2);
    expect(rows.every((row) => row.content_hash === '')).toBe(true);
  });
});
