/** SA4E-479 — ConsoleSchemaBootstrap on in-memory SQLite: creates both tables, idempotent. */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { SqliteAdapter } from '../../../../../../database/adapters/SqliteAdapter.js';
import { ensureConsoleSchema } from '../ConsoleSchemaBootstrap.js';

let db: SqliteAdapter;
beforeAll(async () => { db = new SqliteAdapter(':memory:'); await db.connect(); });
afterAll(async () => { await db.disconnect(); });

describe('ensureConsoleSchema', () => {
  it('creates migration_jobs and migration_backups, twice without error', async () => {
    await ensureConsoleSchema(db);
    await ensureConsoleSchema(db);
    const names = await db.getTableNames();
    expect(names).toContain('migration_jobs');
    expect(names).toContain('migration_backups');
  });

  it('accepts a job row with the documented columns', async () => {
    await db.runAsync(
      `INSERT INTO migration_jobs (job_id, migration_id, kind, state, database_name, user_id) VALUES (?,?,?,?,?,?)`,
      ['j1', 'm009-backlog-schema', 'apply', 'queued', 'sqlite', 'u1']);
    const row = await db.getAsync<{ state: string }>('SELECT state FROM migration_jobs WHERE job_id = ?', ['j1']);
    expect(row?.state).toBe('queued');
  });
});
