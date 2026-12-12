/**
 * SA4E-425 — Retention policy & oldest-prefix pruning for durable agent_event logs.
 *
 * Prunes the oldest prefix atomically while always keeping each run's newest
 * event so `run_seq` stays strictly monotonic and contiguous.
 */

import type { QueryDatabaseAdapter } from '../../database/adapters/DatabaseAdapter.js';
import pino from 'pino';
import { withTransaction } from '../db/tx.js';

const logger = pino({ name: 'sse-retention' });

export interface RetentionPolicy {
  enabled: boolean;
  /** Delete events older than this many days (oldest prefix per run). */
  keepDays?: number;
  /** Per-run cap: keep only the newest N events. */
  maxEventsPerRun?: number;
}

export const DEFAULT_RETENTION_POLICY: RetentionPolicy = {
  enabled: true,
  keepDays: 30,
  maxEventsPerRun: 50_000,
};

/** Env overrides make the policy deploy-time configurable. */
export function resolveRetentionPolicy(env: NodeJS.ProcessEnv = process.env): RetentionPolicy {
  const days = Number.parseInt(env.SSE_EVENT_RETENTION_DAYS ?? '', 10);
  const max = Number.parseInt(env.SSE_EVENT_RETENTION_MAX_PER_RUN ?? '', 10);
  return {
    enabled: env.SSE_EVENT_RETENTION_DISABLED !== '1',
    keepDays: Number.isFinite(days) && days >= 0 ? days : DEFAULT_RETENTION_POLICY.keepDays,
    maxEventsPerRun: Number.isFinite(max) && max > 0 ? max : DEFAULT_RETENTION_POLICY.maxEventsPerRun,
  };
}

/** Prune the oldest prefix atomically while preserving each run's newest event. */
export async function pruneEventLog(
  db: QueryDatabaseAdapter,
  policy: RetentionPolicy,
  now = new Date(),
): Promise<number> {
  if (!policy.enabled) return 0;
  const deleted = await withTransaction(db, async () => {
    let n = 0;
    if (policy.keepDays !== undefined) n += await pruneByAge(db, policy.keepDays, now);
    if (policy.maxEventsPerRun !== undefined) n += await pruneByCount(db, policy.maxEventsPerRun);
    return n;
  });
  if (deleted > 0) logger.info({ deleted }, '[sse] retention pruned oldest prefix');
  return deleted;
}

async function pruneByAge(db: QueryDatabaseAdapter, keepDays: number, now: Date): Promise<number> {
  const cutoff = new Date(now.getTime() - keepDays * 86_400_000)
    .toISOString().slice(0, 19).replace('T', ' '); // match SQLite datetime('now') format
  const res = await db.runAsync(
    `DELETE FROM agent_event WHERE created_at < ?
       AND run_seq < (SELECT MAX(e2.run_seq) FROM agent_event e2 WHERE e2.agent_run_id = agent_event.agent_run_id)`,
    [cutoff],
  );
  return res.changes;
}

async function pruneByCount(db: QueryDatabaseAdapter, maxPerRun: number): Promise<number> {
  const res = await db.runAsync(
    `DELETE FROM agent_event WHERE run_seq <= (
       SELECT MAX(e2.run_seq) FROM agent_event e2 WHERE e2.agent_run_id = agent_event.agent_run_id) - ?`,
    [maxPerRun],
  );
  return res.changes;
}
