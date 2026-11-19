/**
 * SA4E-423 — Agent state recovery: FULL resume from persisted state (16K Doc
 * §15) + event-log hardening for SSE reconnect (AC #16).
 *
 * - loadRunState(): reconstructs the ENTIRE run (session, run, plans, steps,
 *   transitions, approvals, change sets, tool executions, evidence, events)
 *   from persistence — a fresh AgentPersistenceService over the same DB can
 *   resume with zero in-memory state (restart simulation).
 * - verifyEventContiguity(): SSE replay guarantee — event ids must be
 *   consecutive (no gaps = no missing events; uniqueness = no duplicates).
 *
 * State channels mapping (ARCH.md §6.3): plan/steps/transitions/approvals are
 * the persisted channels; loadRunState() is the channel snapshot.
 */

import type { QueryDatabaseAdapter } from '../../database/adapters/DatabaseAdapter.js';

export interface RunStateSnapshot {
  session: Record<string, unknown> | null;
  run: Record<string, unknown> | null;
  plans: Array<Record<string, unknown>>;
  steps: Array<Record<string, unknown>>;
  transitions: Array<Record<string, unknown>>;
  approvals: Array<Record<string, unknown>>;
  changeSets: Array<Record<string, unknown>>;
  toolExecutions: Array<Record<string, unknown>>;
  evidence: Array<Record<string, unknown>>;
  events: Array<{ id: number; run_seq: number; type: string; payload_json: string | null; created_at: string }>;
}

/** Reconstruct the full persisted state of one agent run. */
export async function loadRunState(db: QueryDatabaseAdapter, runId: string): Promise<RunStateSnapshot> {
  const run = (await db.getAsync<Record<string, unknown>>(`SELECT * FROM agent_run WHERE id = ?`, [runId])) ?? null;
  const session = run
    ? ((await db.getAsync<Record<string, unknown>>(`SELECT * FROM chat_session WHERE id = ?`, [run.chat_session_id as string])) ?? null)
    : null;
  const plans = await db.allAsync<Record<string, unknown>>(
    `SELECT * FROM agent_plan WHERE agent_run_id = ? ORDER BY version, id`, [runId]);
  const steps = await db.allAsync<Record<string, unknown>>(
    `SELECT * FROM agent_step WHERE agent_run_id = ? ORDER BY step_index, id`, [runId]);
  const transitions = await db.allAsync<Record<string, unknown>>(
    `SELECT * FROM agent_state_transition WHERE agent_run_id = ? ORDER BY at, id`, [runId]);
  const approvals = await db.allAsync<Record<string, unknown>>(
    `SELECT * FROM approval_request WHERE agent_run_id = ? ORDER BY decision_time, id`, [runId]);
  const changeSets = await db.allAsync<Record<string, unknown>>(
    `SELECT * FROM change_set WHERE agent_run_id = ? ORDER BY created_at, id`, [runId]);
  const toolExecutions = await db.allAsync<Record<string, unknown>>(
    `SELECT * FROM agent_tool_execution WHERE agent_run_id = ? ORDER BY started_at, id`, [runId]);
  const evidence = await db.allAsync<Record<string, unknown>>(
    `SELECT * FROM retrieval_evidence WHERE agent_run_id = ? ORDER BY at, id`, [runId]);
  const rawEvents = await db.allAsync<RunStateSnapshot['events'][number]>(
    `SELECT id, run_seq, type, payload_json, created_at FROM agent_event WHERE agent_run_id = ? ORDER BY run_seq ASC`, [runId]);
  const events = rawEvents.map((e) => ({ ...e, id: Number(e.id), run_seq: Number(e.run_seq) }));
  return { session, run, plans, steps, transitions, approvals, changeSets, toolExecutions, evidence, events };
}

export interface EventContiguityReport {
  contiguous: boolean;
  /** total event rows for the run. */
  count: number;
  /** first/last per-run sequence (null when no events). Values are `run_seq`, not global ids. */
  firstId: number | null;
  lastId: number | null;
  /** missing sequence numbers inside [firstId, lastId] — empty when contiguous. */
  gaps: number[];
  /** duplicated sequence numbers (must always be empty — unique index). */
  duplicates: number[];
}

/**
 * SSE reconnect guarantee (AC #16): the PER-RUN sequence (`run_seq`, V8) is
 * consecutive, so a replay from any cursor yields every later event exactly
 * once. Global `agent_event.id` is deliberately NOT used: it interleaves
 * across runs, so "consecutive ids" is false the moment two runs append.
 */
export async function verifyEventContiguity(
  db: QueryDatabaseAdapter,
  runId: string,
  projectId?: string,
): Promise<EventContiguityReport> {
  const scope = projectId === undefined ? '' : ' AND project_id = ?';
  const rows = await db.allAsync<{ run_seq: number }>(
    `SELECT run_seq FROM agent_event WHERE agent_run_id = ?${scope} ORDER BY run_seq ASC`,
    projectId === undefined ? [runId] : [runId, projectId],
  );
  return buildContiguityReport(rows.map((r) => r.run_seq));
}

function buildContiguityReport(seqs: number[]): EventContiguityReport {
  if (seqs.length === 0) {
    return { contiguous: true, count: 0, firstId: null, lastId: null, gaps: [], duplicates: [] };
  }
  const firstId = seqs[0];
  const lastId = seqs[seqs.length - 1];
  const seen = new Set<number>();
  const duplicates = seqs.filter((s) => (seen.has(s) ? true : (seen.add(s), false)));
  const gaps: number[] = [];
  for (let i = firstId; i <= lastId; i++) if (!seen.has(i)) gaps.push(i);
  return { contiguous: gaps.length === 0 && duplicates.length === 0, count: seqs.length, firstId, lastId, gaps, duplicates };
}

type PlanRow = { id: string; status: string; objective: string; version: number };
type StepRow = { id: string; plan_id: string | null; step_index: number; status: string; dependency_ids: string | string[] | null };
type ApprovalRow = { id: string; decision: string };

/** TDD §4.7 summary: what a restarted agent needs to continue. */
export interface ResumeSummary {
  objective: string | null;
  /** The APPROVED/EXECUTING plan (null when none is current — SEC-08). */
  approvedPlan: PlanRow | null;
  nextStepIndex: number | null;
  /** First PENDING approval (oldest), null when none. */
  pendingApproval: ApprovalRow | null;
  runStatus: string | null;
  planStatus: string | null;
  stepsTotal: number;
  stepsDone: number;
  lastDoneStepIndex: number | null;
  nextStepId: string | null;
  pendingApprovalIds: string[];
  eventCount: number;
}

/** A plan is "current" only once approved: DRAFT/REJECTED/DONE never drive a resume. */
function currentPlan(plans: PlanRow[]): PlanRow | null {
  const live = plans.filter((p) => p.status === 'APPROVED' || p.status === 'EXECUTING');
  return live.length > 0 ? live.reduce((a, b) => (b.version >= a.version ? b : a)) : null;
}

/** Steps whose dependencies are all finished (DONE or SKIPPED); ids unknown to the plan block. */
function isRunnable(step: StepRow, byId: Map<string, StepRow>): boolean {
  const deps: string[] = Array.isArray(step.dependency_ids)
    ? step.dependency_ids
    : typeof step.dependency_ids === 'string' && step.dependency_ids
      ? (JSON.parse(step.dependency_ids) as string[])
      : [];
  return deps.every((d) => ['DONE', 'SKIPPED'].includes(byId.get(d)?.status ?? ''));
}

/** Pure projection of a loaded snapshot (kept separate so tests can feed fixtures). */
export function summarizeRunState(state: RunStateSnapshot): ResumeSummary {
  const plan = currentPlan(state.plans as PlanRow[]);
  const steps = (state.steps as StepRow[]).filter((s) => plan !== null && s.plan_id === plan.id);
  const byId = new Map(steps.map((s) => [s.id, s]));
  const finished = steps.filter((s) => s.status === 'DONE' || s.status === 'SKIPPED');
  const next = steps.find((s) => ['PENDING', 'RUNNING'].includes(s.status) && isRunnable(s, byId));
  const pending = (state.approvals as ApprovalRow[]).filter((a) => a.decision === 'PENDING');
  const done = steps.filter((s) => s.status === 'DONE');
  return {
    objective: plan?.objective ?? null,
    approvedPlan: plan,
    nextStepIndex: next?.step_index ?? null,
    pendingApproval: pending[0] ?? null,
    runStatus: (state.run as { status?: string } | null)?.status ?? null,
    planStatus: plan?.status ?? null,
    stepsTotal: steps.length,
    stepsDone: finished.length,
    lastDoneStepIndex: done.length > 0 ? Math.max(...done.map((s) => s.step_index)) : null,
    nextStepId: next?.id ?? null,
    pendingApprovalIds: pending.map((a) => a.id),
    eventCount: state.events.length,
  };
}

/** TDD §4.7 `AgentStateRecovery`: resume from zero in-memory state. */
export interface AgentStateRecovery {
  summarizeForResume(agentRunId: string): Promise<ResumeSummary>;
}

export function createAgentStateRecovery(db: QueryDatabaseAdapter): AgentStateRecovery {
  return {
    async summarizeForResume(agentRunId: string): Promise<ResumeSummary> {
      return summarizeRunState(await loadRunState(db, agentRunId));
    },
  };
}

/** Convenience wrapper with the TDD §4.7 shape: (agentRunId) → ResumeSummary. */
export async function summarizeForResume(db: QueryDatabaseAdapter, agentRunId: string): Promise<ResumeSummary> {
  return createAgentStateRecovery(db).summarizeForResume(agentRunId);
}