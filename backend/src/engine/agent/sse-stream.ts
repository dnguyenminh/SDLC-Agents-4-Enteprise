/**
 * SA4E-425 — SSE transport over the durable agent event log (16K Doc §15/§17).
 *
 * Ordering guarantee: the durable row ALWAYS commits before a frame is handed
 * to the transport — publish() appends first, then reads back the row.
 *
 * Cursor = PER-RUN sequence (`agent_event.run_seq`, migration V8), never the
 * global AUTOINCREMENT id (it interleaves across runs).
 * Reconnect (AC #16 / FR-SSE-03): replay(runId, projectId, Last-Event-ID)
 *  - refuses a gapped log (SseGapError),
 *  - refuses a cursor that was already pruned (cursor < first-1) or that is
 *    ahead of the log (cursor > last) instead of silently losing events,
 *  - is tenant-scoped (SEC-10): a run of another project is not readable.
 *
 * Retention prunes the OLDEST prefix and always keeps each run's newest event,
 * so run_seq stays monotonic and remaining sequences stay consecutive.
 */
import type { QueryDatabaseAdapter } from '../../database/adapters/DatabaseAdapter.js';
import pino from 'pino';
import { AgentEventLog, type AgentEventRow } from './agent-event-log.js';
import { verifyEventContiguity } from './agent-state-recovery.js';
import { withTransaction } from '../db/tx.js';

const logger = pino({ name: 'sse-stream' });

export const LAST_EVENT_ID_HEADER = 'last-event-id';
/** Opportunistic retention: prune after this many publishes on one transport. */
export const PRUNE_EVERY_N_PUBLISHES = 1000;

export type SseGapReason = 'GAP' | 'CURSOR_PRUNED' | 'CURSOR_AHEAD';

export class SseGapError extends Error {
  constructor(
    readonly runId: string,
    readonly gaps: number[],
    readonly reason: SseGapReason = 'GAP',
    detail = '',
  ) {
    super(`SSE_GAP: run ${runId} has missing event ids [${gaps.join(',')}]${detail ? ` (${reason}: ${detail})` : ''} — refusing replay (fail loud)`);
    this.name = 'SseGapError';
  }
}

/** Run not visible to the caller's project (SEC-10). Same error for "missing" and "foreign". */
export class SseRunNotFoundError extends Error {
  constructor(readonly runId: string) {
    super(`SSE_RUN_NOT_FOUND: ${runId}`);
    this.name = 'SseRunNotFoundError';
  }
}

/** Last-Event-ID header → cursor (absent/invalid = 0 = full replay). */
export function parseLastEventId(header: string | null | undefined): number {
  const cursor = Number.parseInt(header ?? '', 10);
  return Number.isFinite(cursor) && cursor > 0 ? cursor : 0;
}

/** SSE field values must be single-line tokens (frame-injection guard, SEC-10). */
const SSE_EVENT_TYPE = /^[A-Za-z0-9_.:-]{1,64}$/;

/** One SSE frame: id (per-run cursor) + named event + single-line JSON data + blank. */
export function formatSseFrame(event: Pick<AgentEventRow, 'run_seq' | 'type' | 'payload_json'>): string {
  if (!SSE_EVENT_TYPE.test(event.type)) throw new Error(`SSE_INVALID_EVENT_TYPE: ${JSON.stringify(event.type)}`);
  return `id: ${event.run_seq}\nevent: ${event.type}\ndata: ${event.payload_json ?? 'null'}\n\n`;
}

export class SseEventTransport {
  readonly log: AgentEventLog;
  private publishes = 0;

  constructor(
    private readonly db: QueryDatabaseAdapter,
    log?: AgentEventLog,
    private readonly retention: RetentionPolicy = resolveRetentionPolicy(),
  ) {
    this.log = log ?? new AgentEventLog(db);
  }

  /** Durable-before-publish: append commits, then the frame is returned. */
  async publish(runId: string, projectId: string, type: string, payload?: unknown): Promise<string> {
    if (!SSE_EVENT_TYPE.test(type)) throw new Error(`SSE_INVALID_EVENT_TYPE: ${JSON.stringify(type)}`);
    const seq = await this.log.append(runId, projectId, type, payload);
    const rows = await this.log.replay(runId, seq - 1, projectId);
    const row = rows.find((r) => r.run_seq === seq);
    if (!row) throw new Error(`SSE_PUBLISH_RACE: event ${seq} not readable after durable append`);
    logger.debug({ runId, seq, type }, '[sse] durable event published');
    await this.maybePrune();
    return formatSseFrame(row);
  }

  /** Reconnect replay: every event after lastEventId, exactly once, in order. */
  async replay(runId: string, projectId: string, lastEventId = 0): Promise<string[]> {
    await this.assertRunVisible(runId, projectId);
    const report = await verifyEventContiguity(this.db, runId, projectId);
    if (!report.contiguous) throw new SseGapError(runId, report.gaps);
    this.assertCursorInRange(runId, lastEventId, report.firstId, report.lastId);
    const rows = await this.log.replay(runId, lastEventId, projectId);
    return rows.map(formatSseFrame);
  }

  /** Cursor for the client's next reconnect (Last-Event-ID value). */
  async cursor(runId: string, projectId: string): Promise<number> {
    await this.assertRunVisible(runId, projectId);
    return (await verifyEventContiguity(this.db, runId, projectId)).lastId ?? 0;
  }

  /** Apply the retention policy now (also called every PRUNE_EVERY_N_PUBLISHES publishes). */
  async runRetention(policy: RetentionPolicy = this.retention): Promise<number> {
    return pruneEventLog(this.db, policy);
  }

  private async assertRunVisible(runId: string, projectId: string): Promise<void> {
    const run = await this.db.getAsync<{ id: string }>(
      `SELECT id FROM agent_run WHERE id = ? AND project_id = ?`, [runId, projectId]);
    if (!run) throw new SseRunNotFoundError(runId);
  }

  /** FR-SSE-03: cursor 0 = fresh subscribe (always allowed); otherwise it must still be in the log. */
  private assertCursorInRange(runId: string, cursor: number, first: number | null, last: number | null): void {
    if (cursor === 0) return;
    if (first === null || last === null) throw new SseGapError(runId, [], 'CURSOR_AHEAD', `cursor ${cursor}, log empty`);
    if (cursor > last) throw new SseGapError(runId, [], 'CURSOR_AHEAD', `cursor ${cursor} > last ${last}`);
    if (cursor < first - 1) {
      throw new SseGapError(runId, range(cursor + 1, first - 1), 'CURSOR_PRUNED', `cursor ${cursor}, oldest kept ${first}`);
    }
  }

  /**
   * Housekeeping only: the event is already durable, so a retention failure
   * must not fail the publish. It is logged at error level (not swallowed) and
   * retried at the next interval.
   */
  private async maybePrune(): Promise<void> {
    this.publishes += 1;
    if (this.publishes % PRUNE_EVERY_N_PUBLISHES !== 0) return;
    try {
      await this.runRetention();
    } catch (err) {
      logger.error({ err }, '[sse] retention prune failed — will retry at next interval');
    }
  }
}

function range(from: number, to: number): number[] {
  return Array.from({ length: Math.max(0, to - from + 1) }, (_, i) => from + i);
}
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

/**
 * Prune the oldest prefix. Atomic (one transaction), and each run keeps its
 * newest event so run_seq never restarts from 1 (cursor ambiguity).
 */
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
    [cutoff]);
  return res.changes;
}

async function pruneByCount(db: QueryDatabaseAdapter, maxPerRun: number): Promise<number> {
  const res = await db.runAsync(
    `DELETE FROM agent_event WHERE run_seq <= (
       SELECT MAX(e2.run_seq) FROM agent_event e2 WHERE e2.agent_run_id = agent_event.agent_run_id) - ?`,
    [maxPerRun]);
  return res.changes;
}