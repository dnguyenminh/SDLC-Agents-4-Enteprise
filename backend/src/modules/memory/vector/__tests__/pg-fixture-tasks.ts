/**
 * The `pending_tasks` helper of the SA4E-467 integration suites.
 *
 * The table is qualified with the schema name: the search path also contains
 * `public` (the UAT table) ⇒ an unqualified CREATE would be skipped
 * (`IF NOT EXISTS` sees the visible relation) and the test would run against
 * the UAT table instead of the fixture schema.
 */
import type { Client } from 'pg';

/**
 * Create the `pending_tasks` table INSIDE the fixture schema.
 *
 * `withContentHash = false` reproduces the pre-SA4E-468 schema (the column
 * `pending_tasks.content_hash` is missing) — the feature-detect of M9.
 *
 * The table mirrors the CURRENT schema (after the SA4E-468 migration 009):
 * `error_class` + `dead_lettered_at` + `next_attempt_at` are present ⇒ the
 * dead-letter path of the drain (ST-4) writes them instead of failing on a
 * missing column.
 */
export async function createPendingTasks(
  client: Client,
  schema: string,
  withContentHash = true,
): Promise<void> {
  await client.query(
    `CREATE TABLE IF NOT EXISTS "${schema}".pending_tasks (
       id SERIAL PRIMARY KEY, task_type TEXT, entry_id INTEGER, status TEXT, payload TEXT,
       retry_count INTEGER DEFAULT 0, max_retries INTEGER DEFAULT 3, priority INTEGER DEFAULT 0,
       error TEXT, started_at TIMESTAMPTZ, completed_at TIMESTAMPTZ,
       created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
       error_class TEXT, dead_lettered_at TIMESTAMPTZ, next_attempt_at TIMESTAMPTZ${withContentHash ? ', content_hash TEXT' : ''})`);
}

/** Insert one `VECTOR_EMBEDDING` task (PENDING) and return its id. */
export async function insertVectorTask(
  client: Client,
  schema: string,
  entryId: number,
  text: string,
): Promise<number> {
  const inserted = await client.query(
    `INSERT INTO "${schema}".pending_tasks (task_type, entry_id, status, payload)
     VALUES ('VECTOR_EMBEDDING', $1, 'PENDING', $2) RETURNING id`,
    [entryId, JSON.stringify({ text })],
  );
  return Number(inserted.rows[0].id);
}
