/**
 * SA4E-468 / SA4E-479 — the schema pre-flight of the backlog mutations (moved from
 * scripts/kb-backlog/lib/kb-backlog-db.mjs): migration 009 + the dead-letter marker must exist,
 * otherwise the drain would silently run WITHOUT the backoff.
 */
import type { DatabaseAdapter } from '../../../../../../database/adapters/DatabaseAdapter.js';
import { BACKLOG_ERROR_CODES } from '../../../../task-queue/backlog-cli-contract.js';
import { BacklogRefusal } from './backlog-errors.js';

/** The backlog columns the mutation paths need (migration 009 + the marker). */
export const REQUIRED_BACKLOG_COLUMNS: readonly string[] = ['content_hash', 'next_attempt_at', 'error_class', 'dead_lettered_at'];

/** The backlog columns missing from the live schema (current schema only). */
export async function missingBacklogColumns(db: DatabaseAdapter): Promise<string[]> {
  const res = await db.allAsync<{ name: string }>(
    `SELECT column_name AS name FROM information_schema.columns
      WHERE table_schema = current_schema() AND table_name = 'pending_tasks'`);
  const present = new Set(res.map((row) => row.name));
  return REQUIRED_BACKLOG_COLUMNS.filter((column) => !present.has(column));
}

/** Refuse a mutation when a backlog column is missing. @throws BacklogRefusal MIGRATION_MISSING */
export async function assertBacklogColumns(db: DatabaseAdapter): Promise<void> {
  const missing = await missingBacklogColumns(db);
  if (missing.length === 0) return;
  throw new BacklogRefusal(BACKLOG_ERROR_CODES.MIGRATION_MISSING,
    `pending_tasks is missing the backlog columns (${missing.join(', ')}) — apply the 009-pending-task-backlog migration first`,
    { missing });
}
