/**
 * SA4E-468 D34 — the INDEX feature-detect of the 009 migration MUST be
 * schema-aware (the R7.3 follow-up of R7.2 — commit 6c8a98e4).
 *
 * TDD §7.3.4: "every feature-detect MUST be bound to the current schema …
 * if the schema cannot be determined, the feature MUST be treated as MISSING
 * ⇒ fail closed".
 *
 * The suite runs against a REAL PostgreSQL (the shared SA4E-467 fixture: its
 * OWN schema + `SET search_path TO <schema>, public`) ⇒ an index of the SAME
 * name in ANOTHER schema must never make `dedupeIndexReady` report READY
 * (the false positive of the schema-blind detect).
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import { DialectHelper } from '../../../../database/dialect/DialectHelper.js';
import { createPgFixture, type PgFixture } from '../../vector/__tests__/pg-fixture.js';
import { createPendingTasks } from '../../vector/__tests__/pg-fixture-tasks.js';
import { NO_PG_REASON, requireDependency } from '../../vector/__tests__/skip-guard.js';
import {
  DEDUPE_INDEX_NAME, hasIndex, migrate009PendingTaskBacklog,
} from '../009-pending-task-backlog.js';
import { createMigrationDb } from './009-pending-task-backlog.fixtures.js';

let fixture: PgFixture | null = null;
let otherSchema = '';

/** The number of indexes named `name` in the given schema. */
async function indexesIn(client: PgFixture['client'], schema: string, name: string): Promise<number> {
  const res = await client.query(
    'SELECT COUNT(*)::int AS cnt FROM pg_indexes WHERE indexname = $1 AND schemaname = $2', [name, schema]);
  return Number(res.rows[0].cnt);
}

/** The current schema of the connection — `null` when it is undetermined. */
async function currentSchema(client: PgFixture['client']): Promise<string | null> {
  const res = await client.query('SELECT current_schema() AS schema');
  return res.rows[0].schema ?? null;
}

/** A fresh `pending_tasks` table in the fixture schema. */
async function createTasks(pg: PgFixture): Promise<void> {
  await pg.client.query(`DROP TABLE IF EXISTS "${pg.schema}".pending_tasks`);
  await createPendingTasks(pg.client, pg.schema, true);
}

/** An index of the SAME name in ANOTHER schema (the false-positive source). */
async function createForeignIndex(pg: PgFixture): Promise<void> {
  await pg.client.query(`DROP TABLE IF EXISTS "${otherSchema}".probe`);
  await pg.client.query(`CREATE TABLE "${otherSchema}".probe (id INTEGER)`);
  await pg.client.query(`CREATE INDEX "${DEDUPE_INDEX_NAME}" ON "${otherSchema}".probe (id)`);
}

/** Two live rows that share the dedupe key ⇒ the index cannot be created. */
async function insertDuplicateLiveRows(pg: PgFixture): Promise<void> {
  await pg.client.query(
    `INSERT INTO "${pg.schema}".pending_tasks (task_type, entry_id, status, payload, content_hash)
     VALUES ('CODE_ENRICHMENT', 1, 'PENDING', '{}', 'dup'),
            ('CODE_ENRICHMENT', 1, 'PENDING', '{}', 'dup')`);
}

describe('SA4E-468 D34 — the index feature-detect is schema-aware (real PostgreSQL, multi-schema)', () => {
  beforeAll(async () => {
    fixture = await createPgFixture();
    if (!fixture) return;
    otherSchema = `${fixture.schema}_other`;
    await fixture.client.query(`CREATE SCHEMA IF NOT EXISTS ${otherSchema}`);
  }, 120_000);

  afterAll(async () => {
    if (fixture && otherSchema) {
      await fixture.client.query(`DROP SCHEMA IF EXISTS ${otherSchema} CASCADE`).catch(() => undefined);
    }
    await fixture?.cleanup();
    fixture = null;
  });

  beforeEach(async () => {
    if (!fixture) return;
    await createTasks(fixture);
    await fixture.client.query(`SET search_path TO ${fixture.schema}, public`);
  });

  it('D34 — a same-named index in ANOTHER schema does NOT report the dedupe index READY', async (ctx) => {
    const pg = requireDependency(ctx, fixture, NO_PG_REASON);
    await createForeignIndex(pg);
    await insertDuplicateLiveRows(pg);

    // SA4E-468 G6: the dedupe index cannot be built (duplicate live rows) => the migration FAILS.
    await expect(migrate009PendingTaskBacklog(pg.adapter, { backfill: false }))
      .rejects.toThrow(/cannot create the dedupe index/);

    expect(await indexesIn(pg.client, otherSchema, DEDUPE_INDEX_NAME)).toBe(1);
    expect(await indexesIn(pg.client, pg.schema, DEDUPE_INDEX_NAME)).toBe(0);
  });

  it('D34 — the index of the CURRENT schema is still detected (no regression)', async (ctx) => {
    const pg = requireDependency(ctx, fixture, NO_PG_REASON);
    await createForeignIndex(pg);

    const result = await migrate009PendingTaskBacklog(pg.adapter, { backfill: false });

    expect(await indexesIn(pg.client, pg.schema, DEDUPE_INDEX_NAME)).toBe(1);
    expect(result.dedupeIndexReady).toBe(true);
  });

  it('D34 — an undetermined schema reports the index MISSING (fail closed, no driver error)', async (ctx) => {
    const pg = requireDependency(ctx, fixture, NO_PG_REASON);
    await migrate009PendingTaskBacklog(pg.adapter, { backfill: false });
    expect(await indexesIn(pg.client, pg.schema, DEDUPE_INDEX_NAME)).toBe(1);

    await pg.client.query("SET search_path TO ''");
    try {
      expect(await currentSchema(pg.client)).toBeNull();
      const ready = await hasIndex(pg.adapter, new DialectHelper('postgresql'), DEDUPE_INDEX_NAME);
      expect(ready).toBe(false);
    } finally {
      await pg.client.query(`SET search_path TO ${pg.schema}, public`);
    }
  });
});

describe('SA4E-468 D34 — the SQLite branch of the detect is UNCHANGED', () => {
  it('still finds the index of the SQLite catalog', async () => {
    const { adapter } = await createMigrationDb();
    await migrate009PendingTaskBacklog(adapter);

    expect(await hasIndex(adapter, new DialectHelper('sqlite'), DEDUPE_INDEX_NAME)).toBe(true);
  });
});
