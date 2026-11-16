/** SA4E-416 — Agent Plan/Step/Approval persistence (16K Doc §10.6 + §15).
 *  Service layer over migration-V6 tables; enforces: FK ownership to agent_run,
 *  reference-only payloads (§15), resumePoint() for restart resume (AC #12),
 *  approval workflow (decision_time persisted), durable event log BEFORE SSE.
 *  DEV-FIX-1: every mutation + its event is ONE transaction; state changes are
 *  guarded (scoped by run/project, valid source state) via agent-state-guard. */
import { randomUUID } from 'node:crypto';
import type { QueryDatabaseAdapter } from '../../database/adapters/DatabaseAdapter.js';
import { AgentEventLog, assertReferenceOnly } from './agent-event-log.js';
import { withTransaction } from '../db/tx.js';
import {
  AgentStateError, guardedUpdate, PLAN_FROM, STEP_FROM,
  type PlanStatus, type StepStatus,
} from './agent-state-guard.js';
const uuid = () => randomUUID();
export interface ResumePoint {
  lastCompletedStepIndex: number | null;
  nextStepId: string | null;
  nextStepIndex: number | null;
}
export type RunFinalStatus = 'COMPLETED' | 'FAILED' | 'CANCELLED';
export class AgentPersistenceService {
  readonly events: AgentEventLog;
  constructor(private readonly db: QueryDatabaseAdapter) {
    this.events = new AgentEventLog(db);
  }
  /** State change + its durable event commit together or not at all (B2). */
  private tx<T>(fn: () => Promise<T>): Promise<T> {
    return withTransaction(this.db, fn);
  }
  async createSession(
    projectId: string, repositoryId: string, commitId: string, pinnedSnapshotId: string, modelConfig?: unknown,
  ): Promise<string> {
    const id = uuid();
    // SA4E-413 B3: pin only a READY snapshot — check + insert in ONE statement (no TOCTOU).
    // (repository/commit consistency stays with the V6 trigger, which raises on mismatch.)
    const res = await this.db.runAsync(
      `INSERT INTO chat_session (id, project_id, repository_id, commit_id, pinned_code_index_snapshot_id, model_config_snapshot)
       SELECT ?, ?, ?, ?, s.id, ? FROM code_index_snapshot s
       WHERE s.id = ? AND s.project_id = ? AND s.status = 'READY'`,
      [id, projectId, repositoryId, commitId, modelConfig ? assertReferenceOnly(modelConfig) : null, pinnedSnapshotId, projectId],
    );
    if (res.changes === 0) throw new AgentStateError('SNAPSHOT_NOT_READY', `snapshot ${pinnedSnapshotId} is not READY`);
    return id;
  }
  async createRun(sessionId: string, projectId: string): Promise<string> {
    const id = uuid();
    await this.tx(async () => {
      await this.db.runAsync(
        `INSERT INTO agent_run (id, project_id, chat_session_id, status, started_at)
         VALUES (?, ?, ?, 'RUNNING', datetime('now'))`,
        [id, projectId, sessionId],
      );
      await this.transition(id, projectId, 'CREATED', 'RUNNING', 'run started');
      await this.events.append(id, projectId, 'RUN_STARTED', { sessionId });
    });
    return id;
  }
  /** Terminal state of a run (COMPLETED | FAILED | CANCELLED); single-shot. */
  async finishRun(runId: string, projectId: string, status: RunFinalStatus, reason?: string): Promise<void> {
    await this.tx(async () => {
      const res = await this.db.runAsync(
        `UPDATE agent_run SET status = ?, finished_at = datetime('now')
         WHERE id = ? AND project_id = ? AND status = 'RUNNING'`,
        [status, runId, projectId],
      );
      if (res.changes === 0) await this.throwRunNotFinishable(runId, projectId);
      await this.transition(runId, projectId, 'RUNNING', status, reason);
      await this.events.append(runId, projectId, 'RUN_FINISHED', { status });
    });
  }
  private async throwRunNotFinishable(runId: string, projectId: string): Promise<never> {
    const row = await this.db.getAsync<{ status: string }>(
      `SELECT status FROM agent_run WHERE id = ? AND project_id = ?`, [runId, projectId]);
    if (!row) throw new AgentStateError('RUN_NOT_FOUND', `agent_run ${runId}`);
    throw new AgentStateError('RUN_NOT_RUNNING', `agent_run ${runId} is ${row.status}`);
  }
  async savePlan(runId: string, projectId: string, objective: string, acceptanceCriteria?: string, version = 0): Promise<string> {
    const id = uuid();
    await this.tx(async () => {
      await this.db.runAsync(
        `INSERT INTO agent_plan (id, project_id, agent_run_id, version, objective, acceptance_criteria, status)
         VALUES (?, ?, ?, ?, ?, ?, 'DRAFT')`,
        [id, projectId, runId, version, objective, acceptanceCriteria ?? null],
      );
      await this.events.append(runId, projectId, 'PLAN_CREATED', { planId: id, version, objectiveRef: true });
    });
    return id;
  }
  async setPlanStatus(planId: string, projectId: string, runId: string, status: Exclude<PlanStatus, 'DRAFT'>): Promise<void> {
    await this.tx(async () => {
      await guardedUpdate(this.db, {
        table: 'agent_plan', stateColumn: 'status', id: planId, runId, projectId,
        to: status, from: PLAN_FROM[status], notFoundCode: 'PLAN_NOT_FOUND',
      });
      await this.events.append(runId, projectId, 'PLAN_STATUS', { planId, status });
    });
  }
  async addStep(
    runId: string, projectId: string, planId: string | null, stepIndex: number,
    deps?: { dependencyIds?: string[]; inputRef?: string; outputRef?: string },
  ): Promise<string> {
    const id = uuid();
    await this.tx(async () => {
      await this.db.runAsync(
        `INSERT INTO agent_step (id, project_id, agent_run_id, plan_id, step_index, dependency_ids, input_ref, output_ref, status)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'PENDING')`,
        [id, projectId, runId, planId, stepIndex,
         deps?.dependencyIds ? assertReferenceOnly(deps.dependencyIds) : null, deps?.inputRef ?? null, deps?.outputRef ?? null],
      );
      await this.events.append(runId, projectId, 'STEP_ADDED', { stepId: id, stepIndex });
    });
    return id;
  }
  async setStepStatus(stepId: string, runId: string, projectId: string, status: Exclude<StepStatus, 'PENDING'>): Promise<void> {
    const running = status === 'RUNNING';
    await this.tx(async () => {
      await guardedUpdate(this.db, {
        table: 'agent_step', stateColumn: 'status', id: stepId, runId, projectId,
        to: status, from: STEP_FROM[status], notFoundCode: 'STEP_NOT_FOUND',
        extraSet: running ? `attempts = attempts + 1, started_at = datetime('now')` : `finished_at = datetime('now')`,
      });
      await this.events.append(runId, projectId, 'STEP_STATUS', { stepId, status });
    });
  }
  /** AC #12 — resume after restart: last completed step + next step to execute. */
  async resumePoint(runId: string): Promise<ResumePoint> {
    const last = await this.db.getAsync<{ idx: number | null }>(
      `SELECT MAX(step_index) AS idx FROM agent_step WHERE agent_run_id = ? AND status = 'DONE'`,
      [runId],
    );
    const next = await this.db.getAsync<{ id: string; idx: number }>(
      `SELECT id, step_index AS idx FROM agent_step
       WHERE agent_run_id = ? AND status NOT IN ('DONE','SKIPPED')
       ORDER BY step_index ASC LIMIT 1`,
      [runId],
    );
    return {
      lastCompletedStepIndex: last?.idx ?? null,
      nextStepId: next?.id ?? null,
      nextStepIndex: next?.idx ?? null,
    };
  }
  async recordToolExecution(runId: string, projectId: string, stepId: string | null, toolName: string, argsRef?: unknown): Promise<string> {
    const id = uuid();
    await this.tx(async () => {
      await this.db.runAsync(
        `INSERT INTO agent_tool_execution (id, project_id, agent_run_id, step_id, tool_name, args_json, status)
         VALUES (?, ?, ?, ?, ?, ?, 'OK')`,
        [id, projectId, runId, stepId, toolName, argsRef !== undefined ? assertReferenceOnly(argsRef) : null],
      );
      await this.events.append(runId, projectId, 'TOOL_EXECUTED', { executionId: id, toolName });
    });
    return id;
  }
  async recordEvidence(runId: string, projectId: string, snapshotId: string, query: string, resultRefs: string[], score?: number): Promise<string> {
    const id = uuid();
    await this.tx(async () => {
      await this.db.runAsync(
        `INSERT INTO retrieval_evidence (id, project_id, agent_run_id, snapshot_id, query, result_refs, score)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [id, projectId, runId, snapshotId, query, assertReferenceOnly(resultRefs), score ?? null],
      );
      await this.events.append(runId, projectId, 'RETRIEVAL_EVIDENCE', { evidenceId: id });
    });
    return id;
  }
  async registerWorkspace(runId: string, projectId: string, path: string, purpose?: string): Promise<string> {
    const id = uuid();
    await this.db.runAsync(
      `INSERT INTO agent_workspace (id, project_id, agent_run_id, path, purpose) VALUES (?, ?, ?, ?, ?)`,
      [id, projectId, runId, path, purpose ?? null],
    );
    return id;
  }
  async createChangeSet(runId: string, projectId: string, baseCommitId: string, summary?: string): Promise<string> {
    const id = uuid();
    await this.tx(async () => {
      await this.db.runAsync(
        `INSERT INTO change_set (id, project_id, agent_run_id, base_commit_id, summary, status) VALUES (?, ?, ?, ?, ?, 'OPEN')`,
        [id, projectId, runId, baseCommitId, summary ?? null],
      );
      await this.events.append(runId, projectId, 'CHANGE_SET_CREATED', { changeSetId: id });
    });
    return id;
  }
  /** Change set lifecycle end: OPEN → APPLIED | DISCARDED (single-shot). */
  async setChangeSetStatus(changeSetId: string, runId: string, projectId: string, status: 'APPLIED' | 'DISCARDED'): Promise<void> {
    await this.tx(async () => {
      await guardedUpdate(this.db, {
        table: 'change_set', stateColumn: 'status', id: changeSetId, runId, projectId,
        to: status, from: ['OPEN'], notFoundCode: 'CHANGE_SET_NOT_FOUND',
      });
      await this.events.append(runId, projectId, 'CHANGE_SET_STATUS', { changeSetId, status });
    });
  }
  async requestApproval(
    runId: string, projectId: string, action: string, scope: string, changesetId?: string, requestedUser?: string,
  ): Promise<string> {
    const id = uuid();
    await this.tx(async () => {
      await this.db.runAsync(
        `INSERT INTO approval_request (id, project_id, agent_run_id, action, scope, proposed_changeset_id, requested_user, decision)
         VALUES (?, ?, ?, ?, ?, ?, ?, 'PENDING')`,
        [id, projectId, runId, action, scope, changesetId ?? null, requestedUser ?? null],
      );
      await this.events.append(runId, projectId, 'APPROVAL_REQUESTED', { approvalId: id, action, scope });
    });
    return id;
  }
  /** Approval is a one-way gate: PENDING → APPROVED|REJECTED, never overwritten (SEC-07). */
  async decideApproval(approvalId: string, runId: string, projectId: string, decision: 'APPROVED' | 'REJECTED', decidedBy: string): Promise<void> {
    await this.tx(async () => {
      await guardedUpdate(this.db, {
        table: 'approval_request', stateColumn: 'decision', id: approvalId, runId, projectId,
        to: decision, from: ['PENDING'], notFoundCode: 'APPROVAL_NOT_FOUND', invalidCode: 'APPROVAL_ALREADY_DECIDED',
        extraSet: `decided_by = ?, decision_time = datetime('now')`, extraParams: [decidedBy],
      });
      await this.events.append(runId, projectId, 'APPROVAL_DECIDED', { approvalId, decision, decidedBy });
    });
  }
  async transition(runId: string, projectId: string, oldState: string, newState: string, reason?: string): Promise<void> {
    await this.tx(async () => {
      await this.db.runAsync(
        `INSERT INTO agent_state_transition (id, project_id, agent_run_id, old_state, new_state, reason)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [uuid(), projectId, runId, oldState, newState, reason ?? null],
      );
      await this.events.append(runId, projectId, 'STATE_TRANSITION', { oldState, newState });
    });
  }
}
