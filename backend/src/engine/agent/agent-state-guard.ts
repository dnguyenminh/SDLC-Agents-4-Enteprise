/**
 * SA4E-411 DEV-FIX-1 / SA4E-416 — guarded state transitions for agent tables.
 *
 * Every transition is ONE conditional UPDATE scoped by (id, agent_run_id, project_id)
 * and the allowed source states. changes = 0 is then classified (not found vs
 * invalid transition) and thrown — no silent overwrite, no event for a no-op.
 */

import type { QueryDatabaseAdapter } from '../../database/adapters/DatabaseAdapter.js';

export class AgentStateError extends Error {
  constructor(public readonly code: string, message: string) {
    super(`${code}: ${message}`);
    this.name = 'AgentStateError';
  }
}

export type PlanStatus = 'DRAFT' | 'APPROVED' | 'EXECUTING' | 'DONE' | 'REJECTED';
export type StepStatus = 'PENDING' | 'RUNNING' | 'DONE' | 'FAILED' | 'SKIPPED';

/** Allowed predecessor states per target state. */
export const PLAN_FROM: Record<Exclude<PlanStatus, 'DRAFT'>, PlanStatus[]> = {
  APPROVED: ['DRAFT'],
  REJECTED: ['DRAFT', 'APPROVED'],
  EXECUTING: ['APPROVED'],
  DONE: ['EXECUTING'],
};
export const STEP_FROM: Record<StepStatus, StepStatus[]> = {
  PENDING: [],
  RUNNING: ['PENDING', 'FAILED', 'RUNNING'], // FAILED = retry; RUNNING = resume after a crash (attempts++)
  DONE: ['PENDING', 'RUNNING'], // existing callers complete a step without an explicit RUNNING
  FAILED: ['PENDING', 'RUNNING'],
  SKIPPED: ['PENDING', 'FAILED'],
};

export interface GuardedUpdate {
  table: 'agent_plan' | 'agent_step' | 'approval_request' | 'change_set';
  /** Column holding the state (status | decision). */
  stateColumn: 'status' | 'decision';
  id: string;
  runId: string;
  projectId: string;
  to: string;
  from: string[];
  /** Extra "col = expr" assignments, e.g. "finished_at = CURRENT_TIMESTAMP". */
  extraSet?: string;
  extraParams?: unknown[];
  notFoundCode: string;
  /** Error code when the row exists but is not in an allowed source state. */
  invalidCode?: string;
}

/** Run the guarded UPDATE; throws AgentStateError unless exactly one row changed. */
export async function guardedUpdate(db: QueryDatabaseAdapter, u: GuardedUpdate): Promise<void> {
  const marks = u.from.map(() => '?').join(',');
  const extra = u.extraSet ? `, ${u.extraSet}` : '';
  const res = await db.runAsync(
    `UPDATE ${u.table} SET ${u.stateColumn} = ?${extra}
     WHERE id = ? AND agent_run_id = ? AND project_id = ? AND ${u.stateColumn} IN (${marks || "''"})`,
    [u.to, ...(u.extraParams ?? []), u.id, u.runId, u.projectId, ...u.from],
  );
  if (res.changes > 0) return;
  const row = await db.getAsync<{ s: string }>(
    `SELECT ${u.stateColumn} AS s FROM ${u.table} WHERE id = ? AND agent_run_id = ? AND project_id = ?`,
    [u.id, u.runId, u.projectId],
  );
  if (!row) throw new AgentStateError(u.notFoundCode, `${u.table} ${u.id} not found for run ${u.runId}`);
  throw new AgentStateError(u.invalidCode ?? 'INVALID_TRANSITION', `${u.table} ${u.id}: ${row.s} → ${u.to} not allowed`);
}
