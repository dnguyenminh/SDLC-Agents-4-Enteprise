/**
 * SA4E-468 D34 — the multi-schema INTEGRATION proof of the schema-aware detect.
 *
 * TDD §7.3.4: the acceptance is "a multi-schema IT that creates a
 * `pending_tasks` WITHOUT the marker columns MUST observe the fail-closed
 * message (*'apply the pending_tasks migrations before dead-lettering'*), NOT
 * the raw driver error".
 *
 * The suite runs against a REAL PostgreSQL (the shared SA4E-467 fixture: its
 * OWN schema + `SET search_path TO <schema>, public`) ⇒ the `public` schema
 * holds a `pending_tasks` WITH the marker columns ⇒ the schema-blind detect
 * produced a false positive (D34-3) and disabled the guard.
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import { createPgFixture, type PgFixture } from '../../../modules/memory/vector/__tests__/pg-fixture.js';
import { createPendingTasks, insertVectorTask } from '../../../modules/memory/vector/__tests__/pg-fixture-tasks.js';
import { NO_PG_REASON, requireDependency } from '../../../modules/memory/vector/__tests__/skip-guard.js';
import { markDeadLettered, DeadLetterMarkerMissingError, DEAD_LETTER_MARKER_MISSING_CODE } from '../../../modules/memory/task-queue/dead-letter.js';
import { migrate009PendingTaskBacklog } from '../../../modules/memory/migrations/009-pending-task-backlog.js';

let fixture: PgFixture | null = null;

/** The column names of a table in the given schema. */
async function columnsOf(client: PgFixture['client'], schema: string, table: string): Promise<string[]> {
  const rows = await client.query(
    'SELECT column_name FROM information_schema.columns WHERE table_schema = $1 AND table_name = $2 ORDER BY column_name',
    [schema, table]);
  return rows.rows.map((row: { column_name: string }) => row.column_name);
}

/** The failure of a rejected promise — `null` when the call resolved. */
async function failureOf(promise: Promise<unknown>): Promise<Error | null> {
  return promise.then(() => null, (err: unknown) => err as Error);
}

describe('SA4E-468 D34 — the feature-detect is schema-aware (real PostgreSQL, multi-schema)', () => {
  beforeAll(async () => {
    fixture = await createPgFixture();
  }, 120_000);

  afterAll(async () => {
    await fixture?.cleanup();
    fixture = null;
  });

  beforeEach(async () => {
    if (!fixture) return;
    await fixture.client.query(`DROP TABLE IF EXISTS "${fixture.schema}".pending_tasks`);
  });

  it('D34 — a pending_tasks WITHOUT the marker fails CLOSED (not a raw driver error)', async (ctx) => {
    const pg = requireDependency(ctx, fixture, NO_PG_REASON);
    await createPendingTasks(pg.client, pg.schema, false);
    await pg.client.query(`ALTER TABLE "${pg.schema}".pending_tasks DROP COLUMN dead_lettered_at`);
    const id = await insertVectorTask(pg.client, pg.schema, 1, 'x');

    const failure = await failureOf(
      markDeadLettered(pg.adapter, id, 'symbol_not_found', 'symbol_not_found: 999'));

    expect(failure).toBeInstanceOf(Error);
    expect(failure!.message).toContain('apply the pending_tasks migrations before dead-lettering');
    // NOT the raw driver error of the schema-blind detect.
    expect(failure!.message).not.toMatch(/column "dead_lettered_at" does not exist/i);
    expect(failure!.message).not.toMatch(/ER_BAD_FIELD_ERROR/);
    // The typed fail-closed error carries its own code (not a driver code).
    expect((failure as { code?: string }).code).toBe(DEAD_LETTER_MARKER_MISSING_CODE);
  });

  it('D34 — the multi-schema happy path still works (the marker columns are detected)', async (ctx) => {
    const pg = requireDependency(ctx, fixture, NO_PG_REASON);
    await createPendingTasks(pg.client, pg.schema, true);
    const id = await insertVectorTask(pg.client, pg.schema, 1, 'x');

    await markDeadLettered(pg.adapter, id, 'symbol_not_found', 'symbol_not_found: 999');

    const row = await pg.client.query(
      `SELECT status, error, error_class, dead_lettered_at FROM "${pg.schema}".pending_tasks WHERE id = $1`, [id]);
    expect(row.rows[0].status).toBe('FAILED');
    expect(row.rows[0].error).toBe('symbol_not_found: 999');
    expect(row.rows[0].error_class).toBe('symbol_not_found');
    expect(row.rows[0].dead_lettered_at).toBeTruthy();
  });

  it('D34 — the 009 migration ALTERs the CURRENT schema (the public columns do not hide the gap)', async (ctx) => {
    const pg = requireDependency(ctx, fixture, NO_PG_REASON);
    await createPendingTasks(pg.client, pg.schema, false);
    const publicBefore = await columnsOf(pg.client, 'public', 'pending_tasks');
    expect(publicBefore).toContain('content_hash');

    const result = await migrate009PendingTaskBacklog(pg.adapter, { backfill: false });

    expect(result.columnsAdded).toContain('content_hash');
    expect(await columnsOf(pg.client, pg.schema, 'pending_tasks')).toContain('content_hash');
    expect(await columnsOf(pg.client, 'public', 'pending_tasks')).toEqual(publicBefore);
  });

  it('D34 — an undetermined schema reports the column MISSING (fail closed)', async (ctx) => {
    const pg = requireDependency(ctx, fixture, NO_PG_REASON);
    await createPendingTasks(pg.client, pg.schema, true);
    const id = await insertVectorTask(pg.client, pg.schema, 1, 'x');
    await pg.client.query("SET search_path TO ''");
    try {
      const failure = await failureOf(
        markDeadLettered(pg.adapter, id, 'symbol_not_found', 'symbol_not_found: 999'));
      expect(failure).toBeInstanceOf(Error);
      expect(failure!.message).toContain('apply the pending_tasks migrations before dead-lettering');
      expect(failure!.message).not.toMatch(/does not exist/i);
    } finally {
      await pg.client.query(`SET search_path TO ${pg.schema}, public`);
    }
  });
});
