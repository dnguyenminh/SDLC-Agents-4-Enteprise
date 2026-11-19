/**
 * SA4E-425 — SSE transport over the durable agent event log (16K Doc §15/§17).
 *
 * Ordering guarantee: durable row ALWAYS commits before emission — publish()
 * appends first, verifies the committed row, notifies live subscribers via
 * emitRunEvent(), then returns the formatted SSE frame.
 */
import type { QueryDatabaseAdapter } from '../../database/adapters/DatabaseAdapter.js';
import pino from 'pino';
import { AgentEventLog, type AgentEventRow } from './agent-event-log.js';
import { verifyEventContiguity } from './agent-state-recovery.js';
import { emitRunEvent } from './sse-live-hub.js';
import {
  DEFAULT_RETENTION_POLICY,
  pruneEventLog,
  resolveRetentionPolicy,
  type RetentionPolicy,
} from './sse-retention.js';

export { DEFAULT_RETENTION_POLICY, pruneEventLog, resolveRetentionPolicy, type RetentionPolicy };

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

/** Last-Event-ID header -> cursor (absent/invalid = 0 = full replay). */
export function parseLastEventId(header: string | null | undefined): number {
  const cursor = Number.parseInt(header ?? '', 10);
  return Number.isFinite(cursor) && cursor > 0 ? cursor : 0;
}

/** SSE field values must be single-line tokens (frame-injection guard, SEC-10). */
const SSE_EVENT_TYPE = /^[A-Za-z0-9_.:-]{1,64}$/;

/** One SSE frame: id (per-run cursor) + named event + single-line JSON data + blank. */
export function formatSseFrame(event: Pick<AgentEventRow, 'run_seq' | 'type' | 'payload_json'>): string {
  if (!SSE_EVENT_TYPE.test(event.type)) throw new Error(`SSE_INVALID_EVENT_TYPE: ${JSON.stringify(event.type)}`);
  const data = typeof event.payload_json === 'string' ? event.payload_json : JSON.stringify(event.payload_json ?? null);
  return `id: ${event.run_seq}\nevent: ${event.type}\ndata: ${data}\n\n`;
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

  /** Durable-before-publish: append commits, verify row, emit to live hub, return frame. */
  async publish(runId: string, projectId: string, type: string, payload?: unknown): Promise<string> {
    if (!SSE_EVENT_TYPE.test(type)) throw new Error(`SSE_INVALID_EVENT_TYPE: ${JSON.stringify(type)}`);
    const seq = await this.log.append(runId, projectId, type, payload, { emit: false });
    const rows = await this.log.replay(runId, seq - 1, projectId);
    const row = rows.find((r) => r.run_seq === seq);
    if (!row) throw new Error(`SSE_PUBLISH_RACE: event ${seq} not readable after durable append`);
    emitRunEvent(runId, row);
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
      `SELECT id FROM agent_run WHERE id = ? AND project_id = ?`,
      [runId, projectId],
    );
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
