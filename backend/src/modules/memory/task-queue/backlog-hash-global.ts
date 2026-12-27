/**
 * The R7 global context — the per-project breakdown — SA4E-468.
 *
 * TDD §7.4.1 (F‑m3) + D28. The R7 mutation is PROJECT-SCOPED (D‑SEC‑02) ⇒
 * the live rows of the OTHER projects keep an empty `content_hash` ⇒ the
 * GLOBAL `liveRowsWithoutHash` does NOT become 0 after the batch.
 *
 * The report therefore publishes the per-project breakdown so the residual is
 * EXPLAINED instead of contradicting the scope number.
 *
 * Every query here is READ-ONLY.
 */
import type { DatabaseAdapter } from '../../../database/adapters/DatabaseAdapter.js';

/** The key used for the rows whose `project_id` IS NULL. */
export const NULL_PROJECT_KEY = '(null)';

/** The global count of the live rows without a hash — every project, every type. */
export async function countGlobalLiveWithoutHash(db: DatabaseAdapter): Promise<number> {
  const row = await db.getAsync<{ cnt: number }>(
    `SELECT COUNT(*) AS cnt FROM pending_tasks
      WHERE status IN ('PENDING', 'PROCESSING')
        AND (content_hash IS NULL OR content_hash = '')`,
  );
  return Number(row?.cnt ?? 0);
}

/** The global `liveRowsWithoutHash` broken down by project. */
export async function countLiveWithoutHashByProject(
  db: DatabaseAdapter,
): Promise<Record<string, number>> {
  const rows = await db.allAsync<{ project_id: string | null; cnt: number }>(
    `SELECT project_id, COUNT(*) AS cnt FROM pending_tasks
      WHERE status IN ('PENDING', 'PROCESSING')
        AND (content_hash IS NULL OR content_hash = '')
      GROUP BY project_id`,
  );
  const out: Record<string, number> = {};
  for (const row of rows) {
    const key = row.project_id ?? NULL_PROJECT_KEY;
    out[key] = (out[key] ?? 0) + Number(row.cnt);
  }
  return out;
}

/** The global `liveRowsWithoutHash` broken down by task type. */
export async function countLiveWithoutHashByTaskType(
  db: DatabaseAdapter,
): Promise<Record<string, number>> {
  const rows = await db.allAsync<{ task_type: string; cnt: number }>(
    `SELECT task_type, COUNT(*) AS cnt FROM pending_tasks
      WHERE status IN ('PENDING', 'PROCESSING')
        AND (content_hash IS NULL OR content_hash = '')
      GROUP BY task_type`,
  );
  const out: Record<string, number> = {};
  for (const row of rows) out[row.task_type] = Number(row.cnt);
  return out;
}

/** `COUNT(*) FROM pending_tasks` — the invariant of R7‑4. */
export async function countPendingTasks(db: DatabaseAdapter): Promise<number> {
  const row = await db.getAsync<{ cnt: number }>('SELECT COUNT(*) AS cnt FROM pending_tasks');
  return Number(row?.cnt ?? 0);
}
