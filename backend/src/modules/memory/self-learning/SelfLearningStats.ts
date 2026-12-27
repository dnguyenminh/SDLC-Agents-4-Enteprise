/**
 * SA4E-474 (AC-H.6) — the four self-learning counters, read straight from the real tables so the
 * numbers always match the data: citations recorded, entries scored, promotion candidates, promote rate.
 */
import type { DatabaseAdapter } from '../../../database/adapters/DatabaseAdapter.js';
import type { SelfLearningStats } from './models/SelfLearning.js';

async function count(db: DatabaseAdapter, sql: string): Promise<number> {
  const row = await db.getAsync<{ c: number | string }>(sql);
  return Number(row?.c ?? 0);
}

/** Query the counters. A missing promotion table (never created) counts as zero candidates. */
export async function getSelfLearningStats(db: DatabaseAdapter): Promise<SelfLearningStats> {
  const citationsRecorded = await count(db, 'SELECT COUNT(*) AS c FROM citations');
  const entriesScored = await count(db, 'SELECT COUNT(*) AS c FROM quality_scores');
  const queue = await queueCounts(db);
  const reviewed = queue.approved + queue.rejected;
  return {
    citationsRecorded, entriesScored, promotionCandidates: queue.total,
    promotionsApproved: queue.approved, promotionsRejected: queue.rejected,
    promoteRate: reviewed === 0 ? null : queue.approved / reviewed,
  };
}

async function queueCounts(db: DatabaseAdapter): Promise<{ total: number; approved: number; rejected: number }> {
  const exists = await db.getAsync<{ c: number | string }>(
    db.getEngine() === 'sqlite'
      ? "SELECT COUNT(*) AS c FROM sqlite_master WHERE type='table' AND name='kb_promotion_queue'"
      : "SELECT COUNT(*) AS c FROM information_schema.tables WHERE table_name='kb_promotion_queue' AND table_schema = current_schema()");
  if (Number(exists?.c ?? 0) === 0) return { total: 0, approved: 0, rejected: 0 };
  const rows = await db.allAsync<{ status: string; c: number | string }>(
    'SELECT status, COUNT(*) AS c FROM kb_promotion_queue GROUP BY status');
  const by = (s: string) => Number(rows.find((r) => r.status === s)?.c ?? 0);
  return { total: rows.reduce((a, r) => a + Number(r.c), 0), approved: by('APPROVED'), rejected: by('REJECTED') };
}
