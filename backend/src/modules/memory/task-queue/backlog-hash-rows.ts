/**
 * The R7 row mechanics — the SELECT / UPDATE of the live rows — SA4E-468.
 *
 * TDD §7.4.2 (R7‑2 … R7‑5) + §7.4.3 (the 23505 mapping). Every query is
 * PARAMETERISED — the scope values never reach the SQL as raw text.
 *
 * The row count of `pending_tasks` is INVARIANT (R7‑4): the duplicate rows are
 * MOVED to FAILED, never deleted.
 */
import type { DatabaseAdapter } from '../../../database/adapters/DatabaseAdapter.js';
import { DialectHelper } from '../../../database/dialect/DialectHelper.js';
import type { LiveHashRow } from './backlog-hash-types.js';

/** The number of rows per backfill statement — keeps the parameter count bounded. */
const BACKFILL_CHUNK = 200;

/** The error text of a moved duplicate row — it MUST start with `duplicate_live`. */
export const DUPLICATE_LIVE_ERROR =
  'duplicate_live: resolved by R7 — the row with the smaller id was kept';

/** The error class of a moved duplicate row (TDD §4.1 / §4.3). */
export const DUPLICATE_LIVE_CLASS = 'duplicate_live';

/** The scope of an R7 run — the project + the task types. */
export interface HashScope {
  projectScope: string;
  taskTypes: string[];
}

/**
 * EVERY live row — the analysis reads the whole live set ONCE and derives the
 * scope view from it (the global numbers are the CONTEXT of the report — D28).
 *
 * The rows are read with `SELECT` only — the mutation statements carry the
 * project scope in their WHERE clause, so a row of another project can never
 * be written even if the in-memory filter were wrong.
 */
export async function selectLiveRows(db: DatabaseAdapter): Promise<LiveHashRow[]> {
  return db.allAsync<LiveHashRow>(
    `SELECT id, entry_id, task_type, payload, content_hash, project_id, created_at
       FROM pending_tasks
      WHERE status IN ('PENDING', 'PROCESSING')
      ORDER BY id`,
  );
}

/** The live rows WITHOUT a hash — the rows the dedupe index cannot protect. */
export async function countLiveWithoutHash(
  db: DatabaseAdapter, scope: HashScope,
): Promise<number> {
  const placeholders = scope.taskTypes.map(() => '?').join(', ');
  const row = await db.getAsync<{ cnt: number }>(
    `SELECT COUNT(*) AS cnt FROM pending_tasks
      WHERE status IN ('PENDING', 'PROCESSING') AND project_id = ?
        AND task_type IN (${placeholders})
        AND (content_hash IS NULL OR content_hash = '')`,
    [scope.projectScope, ...scope.taskTypes],
  );
  return Number(row?.cnt ?? 0);
}

/**
 * Move a duplicate row to FAILED — the row is RETAINED (R7‑3).
 *
 * `error_class = 'duplicate_live'` + `dead_lettered_at = now()` + the terminal
 * markers cleared. The `error` text starts with `duplicate_live` so the
 * classifier (`decideDeadLetter`) reads the class back from the raw text.
 *
 * The project scope is part of the WHERE clause (D‑SEC‑02): a row of another
 * project can NEVER be written, whatever the in-memory analysis says.
 */
export async function moveDuplicateToFailed(
  db: DatabaseAdapter, rowId: number, projectScope: string,
): Promise<void> {
  const now = new DialectHelper(db.getEngine()).now();
  await db.runAsync(
    `UPDATE pending_tasks
        SET status = 'FAILED', error_class = ?, dead_lettered_at = ${now},
            error = ?, completed_at = NULL, started_at = NULL
      WHERE id = ? AND project_id = ?`,
    [DUPLICATE_LIVE_CLASS, DUPLICATE_LIVE_ERROR, rowId, projectScope],
  );
}

/** The rows whose `content_hash` is (re)written. */
export interface HashWrite {
  id: number;
  hash: string;
}

/** Write the hashes — chunked, parameterised, one statement per chunk. */
export async function backfillContentHash(
  db: DatabaseAdapter, writes: HashWrite[], projectScope: string,
): Promise<number> {
  let written = 0;
  for (let offset = 0; offset < writes.length; offset += BACKFILL_CHUNK) {
    const chunk = writes.slice(offset, offset + BACKFILL_CHUNK);
    await db.runAsync(buildBackfillStatement(chunk), backfillParams(chunk, projectScope));
    written += chunk.length;
  }
  return written;
}

/** The `CASE` statement of one backfill chunk — portable SQL (no `UPDATE … FROM`). */
function buildBackfillStatement(chunk: HashWrite[]): string {
  const cases = chunk.map(() => 'WHEN id = ? THEN ?').join(' ');
  const ids = chunk.map(() => '?').join(', ');
  return `UPDATE pending_tasks SET content_hash = CASE ${cases} ELSE content_hash END
            WHERE id IN (${ids}) AND project_id = ?`;
}

/** The parameters of one backfill chunk — the ids first, then the hashes. */
function backfillParams(chunk: HashWrite[], projectScope: string): unknown[] {
  const params: unknown[] = [];
  for (const write of chunk) params.push(write.id, write.hash);
  for (const write of chunk) params.push(write.id);
  params.push(projectScope);
  return params;
}
