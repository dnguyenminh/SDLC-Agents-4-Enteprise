/**
 * 009-pending-task-backlog — the SAFE content-hash backfill — SA4E-468.
 *
 * TDD §7.1.3 (the backfill computes the sha256 of the canonical payload) +
 * the SM safety rules:
 *   - a payload that does not parse keeps the EMPTY hash — the empty hash is
 *     EXCLUDED from the partial unique index, so a broken payload can never
 *     block the queue and can never lose data;
 *   - a LIVE row (PENDING/PROCESSING) that already carries the same dedupe
 *     key keeps the empty hash — the unique index would reject the update.
 *
 * The hash is computed in Node (portable — SQLite has no `sha256`).
 *
 * OWNED BY SA4E-468.
 */
import type { DatabaseAdapter } from '../../../database/adapters/DatabaseAdapter.js';
import { computeContentHashFromStored } from '../task-queue/content-hash.js';
import pino from 'pino';

const logger = pino({ name: 'migration-009-backfill' });

/** The batch size of the backfill UPDATE (bounded parameter count). */
const BACKFILL_BATCH = 200;

/** The measured outcome of the backfill. */
export interface BackfillResult {
  /** The rows whose hash was written. */
  readonly backfilled: number;
  /** The rows that kept the empty hash (unparsable payload or live duplicate). */
  readonly backfillSkipped: number;
}

/**
 * Hash the pre-existing rows — SAFE by construction.
 *
 * @param db The adapter.
 * @param taskType The task type the backfill covers (default: CODE_ENRICHMENT).
 * @param limit The bound of one run.
 */
export async function backfillContentHash(
  db: DatabaseAdapter, taskType: string, limit: number,
): Promise<BackfillResult> {
  if (limit <= 0) return { backfilled: 0, backfillSkipped: 0 };
  const rows = await db.allAsync<{ id: number; entry_id: number; task_type: string; payload: string; status: string }>(
    `SELECT id, entry_id, task_type, payload, status FROM pending_tasks
      WHERE task_type = ? AND (content_hash IS NULL OR content_hash = '')
      ORDER BY id LIMIT ?`,
    [taskType, limit],
  );
  if (rows.length === 0) return { backfilled: 0, backfillSkipped: 0 };

  const plan = planBackfill(rows, await liveHashKeys(db));
  let backfilled = 0;
  let skipped = plan.skipped;
  for (const batch of chunk(plan.pending, BACKFILL_BATCH)) {
    if (await writeBatch(db, batch)) backfilled += batch.length;
    else skipped += batch.length;
  }
  return { backfilled, backfillSkipped: skipped };
}
/** Decide which rows get a hash: unparsable payloads and live duplicates keep the empty hash. */
function planBackfill(
  rows: Array<{ id: number; entry_id: number; task_type: string; payload: string; status: string }>,
  taken: Set<string>,
): { pending: Array<{ id: number; hash: string }>; skipped: number } {
  const pending: Array<{ id: number; hash: string }> = [];
  let skipped = 0;
  for (const row of rows) {
    const hash = computeContentHashFromStored(row.payload);
    const key = `${row.entry_id}|${row.task_type}|${hash}`;
    if (!hash || (isLive(row.status) && taken.has(key))) { skipped += 1; continue; }
    if (isLive(row.status)) taken.add(key);
    pending.push({ id: row.id, hash });
  }
  return { pending, skipped };
}
/** One batched UPDATE; false (logged, rows COUNTED as skipped by the caller) when it fails. */
async function writeBatch(db: DatabaseAdapter, batch: Array<{ id: number; hash: string }>): Promise<boolean> {
  const cases = batch.map(() => 'WHEN ? THEN ?').join(' ');
  const params: unknown[] = [];
  for (const item of batch) params.push(item.id, item.hash);
  for (const item of batch) params.push(item.id);
  try {
    await db.runAsync(
      `UPDATE pending_tasks SET content_hash = CASE id ${cases} ELSE content_hash END
        WHERE id IN (${batch.map(() => '?').join(', ')})`,
      params,
    );
    return true;
  } catch (err) {
    // The rows keep the empty hash (safe: outside the index) and are COUNTED as skipped in the result.
    logger.warn({ err, rows: batch.length }, '[migration-009] a backfill batch failed — its rows keep the empty hash');
    return false;
  }
}
/** The dedupe keys already carried by a LIVE row (the index would reject a duplicate). */
async function liveHashKeys(db: DatabaseAdapter): Promise<Set<string>> {
  const rows = await db.allAsync<{ entry_id: number; task_type: string; content_hash: string }>(
    `SELECT entry_id, task_type, content_hash FROM pending_tasks
      WHERE status IN ('PENDING', 'PROCESSING') AND content_hash IS NOT NULL AND content_hash <> ''`,
  );
  return new Set(rows.map((r) => `${r.entry_id}|${r.task_type}|${r.content_hash}`));
}

/** Is the status one of the two live statuses? */
function isLive(status: string): boolean {
  return status === 'PENDING' || status === 'PROCESSING';
}

/** Split an array into chunks of `size`. */
function chunk<T>(items: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}
