/**
 * SA4E-416 — Durable agent event log (16K Doc §15).
 *
 * Contract: the durable row is written BEFORE any SSE emission — the SSE layer
 * (SA4E-425) must call append() first, then publish; clients replay via
 * Last-Event-ID (replay(afterEventId)).
 *
 * Payload rule (§15): reference-only JSON — evidence IDs / artifact refs, never
 * full content. assertReferenceOnly() enforces a hard size cap.
 */

import type { QueryDatabaseAdapter } from '../../database/adapters/DatabaseAdapter.js';
import pino from 'pino';
import { afterCommit } from '../db/tx.js';
import { emitRunEvent } from './sse-live-hub.js';

const logger = pino({ name: 'agent-event-log' });

export const MAX_PAYLOAD_CHARS = 2048;

export class PayloadTooLargeError extends Error {
  constructor(public readonly size: number) {
    super(`PAYLOAD_TOO_LARGE: ${size} > ${MAX_PAYLOAD_CHARS} chars — store a reference, not content (§15)`);
  }
}

/** Serialize + enforce reference-only payloads. Throws PayloadTooLargeError. */
export function assertReferenceOnly(payload: unknown): string {
  const json = JSON.stringify(payload ?? null);
  if (json.length > MAX_PAYLOAD_CHARS) throw new PayloadTooLargeError(json.length);
  return json;
}

export interface AgentEventRow {
  /** Global AUTOINCREMENT row id (storage detail — NOT the SSE cursor). */
  id: number;
  /** Per-run sequence (1,2,3…): the SSE event id / Last-Event-ID cursor (V8). */
  run_seq: number;
  agent_run_id: string;
  type: string;
  payload_json: string | null;
  created_at: string;
}

export class AgentEventLog {
  constructor(private readonly db: QueryDatabaseAdapter) {}

  /**
   * Durable append — call BEFORE publishing the event over SSE.
   * Returns the per-run sequence (`run_seq`), assigned inside the INSERT by a
   * V8 trigger; the row is located by THIS statement's lastInsertRowid, never
   * by MAX(): a concurrent writer could otherwise hand us someone else's value.
   */
  async append(
    runId: string,
    projectId: string,
    type: string,
    payload?: unknown,
    opts?: { emit?: boolean },
  ): Promise<number> {
    const json = payload === undefined ? null : assertReferenceOnly(payload);
    const res = await this.db.runAsync(
      `INSERT INTO agent_event (project_id, agent_run_id, type, payload_json) VALUES (?, ?, ?, ?)`,
      [projectId, runId, type, json],
    );
    const raw = await this.db.getAsync<AgentEventRow>(
      `SELECT id, run_seq, agent_run_id, type, payload_json, created_at FROM agent_event WHERE id = ?`,
      [Number(res.lastInsertRowid)],
    );
    if (!raw) throw new Error(`AGENT_EVENT_NOT_READABLE: ${runId}/${type}`);
    const row: AgentEventRow = { ...raw, id: Number(raw.id), run_seq: Number(raw.run_seq) };
    if (opts?.emit !== false) afterCommit(this.db, () => emitRunEvent(runId, row));
    logger.debug({ runId, runSeq: row.run_seq, type }, '[agent-event] appended (durable before publish)');
    return row.run_seq;
  }

  /**
   * Replay for SSE Last-Event-ID: events of this run strictly after `afterSeq`.
   * SEC-10: when `projectId` is given the read is tenant-scoped (the SSE
   * transport always passes it).
   */
  async replay(runId: string, afterSeq = 0, projectId?: string): Promise<AgentEventRow[]> {
    const scope = projectId === undefined ? '' : ' AND project_id = ?';
    const params = projectId === undefined ? [runId, afterSeq] : [runId, afterSeq, projectId];
    const rows = await this.db.allAsync<AgentEventRow>(
      `SELECT id, run_seq, agent_run_id, type, payload_json, created_at
       FROM agent_event WHERE agent_run_id = ? AND run_seq > ?${scope} ORDER BY run_seq ASC`,
      params,
    );
    return rows.map((r) => ({ ...r, id: Number(r.id), run_seq: Number(r.run_seq) }));
  }
}