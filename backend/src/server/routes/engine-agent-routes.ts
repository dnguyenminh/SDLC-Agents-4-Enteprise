/**
 * SA4E-411 Wave 2 (Gap #2) — Agent persistence & state recovery HTTP routes.
 * Mounted under /api/engine (inherits jwtAuthStrict from HttpRouteRegistrar).
 * AgentPersistenceService appends durable agent_event rows in-tx — no duplicate publish.
 */

import { Hono, type Context } from 'hono';
import pino, { type Logger } from 'pino';
import type { QueryDatabaseAdapter } from '../../database/adapters/DatabaseAdapter.js';
import { AgentPersistenceService, type RunFinalStatus } from '../../engine/agent/agent-persistence.js';
import { AgentStateError, type PlanStatus, type StepStatus } from '../../engine/agent/agent-state-guard.js';
import { loadRunState, summarizeRunState } from '../../engine/agent/agent-state-recovery.js';
import {
  assertApprovalOwned, assertRunOwned, assertSessionOwned, extractProjectId,
  invalidBodyResponse, mapAgentError, parseJsonBody, projectRequiredResponse,
  readOptionalString, readRequiredString, resolveReadySnapshot,
} from './engine-agent-helpers.js';

export interface EngineAgentRouteDeps {
  db: QueryDatabaseAdapter | (() => QueryDatabaseAdapter);
  logger?: Logger;
}

const VALID_FINAL_STATUSES = new Set<RunFinalStatus>(['COMPLETED', 'FAILED', 'CANCELLED']);
const VALID_PLAN_STATUSES = new Set<Exclude<PlanStatus, 'DRAFT'>>(['APPROVED', 'EXECUTING', 'DONE', 'REJECTED']);
const VALID_STEP_STATUSES = new Set<Exclude<StepStatus, 'PENDING'>>(['RUNNING', 'DONE', 'FAILED', 'SKIPPED']);
const VALID_DECISIONS = new Set<'APPROVED' | 'REJECTED'>(['APPROVED', 'REJECTED']);

async function withJsonAuth(
  c: Context, logger: Logger, allowEmpty: boolean,
  fn: (projectId: string, body: Record<string, unknown>) => Promise<Response>,
): Promise<Response> {
  const projectId = extractProjectId(c);
  if (!projectId) return projectRequiredResponse(c);
  const body = await parseJsonBody(c, allowEmpty);
  if (!body) return invalidBodyResponse(c);
  try { return await fn(projectId, body); } catch (err) { return mapAgentError(c, err, logger); }
}

async function handleCreateSession(c: Context, db: QueryDatabaseAdapter, logger: Logger): Promise<Response> {
  return withJsonAuth(c, logger, true, async (projectId, body) => {
    const snap = await resolveReadySnapshot(db, projectId, {
      repositoryId: readOptionalString(body, 'repository_id'),
      indexSnapshotId: readOptionalString(body, 'index_snapshot_id'),
    });
    if (!snap) return c.json({ data: null, error: { code: 'NO_READY_SNAPSHOT', message: 'No READY code index snapshot found' } }, 404);
    const modelConfig = body.model_config_snapshot ?? body.model_config;
    const sessionId = await new AgentPersistenceService(db).createSession(
      projectId, snap.repositoryId, snap.commitId, snap.snapshotId, modelConfig,
    );
    return c.json({
      data: { sessionId, repositoryId: snap.repositoryId, commitId: snap.commitId, indexSnapshotId: snap.snapshotId }, error: null,
    }, 201);
  });
}

async function handleCreateRun(c: Context, db: QueryDatabaseAdapter, logger: Logger): Promise<Response> {
  return withJsonAuth(c, logger, false, async (projectId, body) => {
    const sessionId = readRequiredString(body, 'session_id');
    await assertSessionOwned(db, sessionId, projectId);
    const runId = await new AgentPersistenceService(db).createRun(sessionId, projectId);
    return c.json({ data: { runId, sessionId, status: 'RUNNING' }, error: null }, 201);
  });
}

async function handleFinishRun(c: Context, db: QueryDatabaseAdapter, logger: Logger): Promise<Response> {
  return withJsonAuth(c, logger, false, async (projectId, body) => {
    const runId = c.req.param('runId') ?? '';
    const status = readRequiredString(body, 'status') as RunFinalStatus;
    if (!VALID_FINAL_STATUSES.has(status)) throw new AgentStateError('INVALID_ARGS', `invalid run status: ${status}`);
    await new AgentPersistenceService(db).finishRun(runId, projectId, status, readOptionalString(body, 'reason'));
    return c.json({ data: { runId, status }, error: null }, 200);
  });
}

async function handleResumeRun(c: Context, db: QueryDatabaseAdapter, logger: Logger): Promise<Response> {
  const projectId = extractProjectId(c);
  if (!projectId) return projectRequiredResponse(c);
  const runId = c.req.param('runId') ?? '';
  try {
    await assertRunOwned(db, runId, projectId);
    const state = await loadRunState(db, runId);
    return c.json({ data: { state, summary: summarizeRunState(state) }, error: null }, 200);
  } catch (err) {
    return mapAgentError(c, err, logger);
  }
}

async function handleSavePlan(c: Context, db: QueryDatabaseAdapter, logger: Logger): Promise<Response> {
  return withJsonAuth(c, logger, false, async (projectId, body) => {
    const runId = c.req.param('runId') ?? '';
    await assertRunOwned(db, runId, projectId);
    const objective = readRequiredString(body, 'objective');
    const version = body.version === undefined ? 0 : Number(body.version);
    if (!Number.isInteger(version) || version < 0) throw new AgentStateError('INVALID_ARGS', 'version must be integer >= 0');
    const planId = await new AgentPersistenceService(db).savePlan(
      runId, projectId, objective, readOptionalString(body, 'acceptance_criteria'), version,
    );
    return c.json({ data: { planId, runId, version, status: 'DRAFT' }, error: null }, 201);
  });
}

async function handleSetPlanStatus(c: Context, db: QueryDatabaseAdapter, logger: Logger): Promise<Response> {
  return withJsonAuth(c, logger, false, async (projectId, body) => {
    const runId = c.req.param('runId') ?? '';
    const planId = c.req.param('planId') ?? '';
    const status = readRequiredString(body, 'status') as Exclude<PlanStatus, 'DRAFT'>;
    if (!VALID_PLAN_STATUSES.has(status)) throw new AgentStateError('INVALID_ARGS', `invalid plan status: ${status}`);
    await new AgentPersistenceService(db).setPlanStatus(planId, projectId, runId, status);
    return c.json({ data: { planId, runId, status }, error: null }, 200);
  });
}

function parseDependencyIds(raw: unknown): string[] | undefined {
  if (raw === undefined || raw === null) return undefined;
  if (!Array.isArray(raw) || !raw.every((x) => typeof x === 'string')) {
    throw new AgentStateError('INVALID_ARGS', 'dependency_ids must be string[]');
  }
  return raw;
}

async function handleAddStep(c: Context, db: QueryDatabaseAdapter, logger: Logger): Promise<Response> {
  return withJsonAuth(c, logger, false, async (projectId, body) => {
    const runId = c.req.param('runId') ?? '';
    await assertRunOwned(db, runId, projectId);
    if (typeof body.step_index !== 'number' || !Number.isInteger(body.step_index) || body.step_index < 0) {
      throw new AgentStateError('INVALID_ARGS', 'step_index must be integer >= 0');
    }
    const stepId = await new AgentPersistenceService(db).addStep(
      runId, projectId, readOptionalString(body, 'plan_id') ?? null, body.step_index,
      { dependencyIds: parseDependencyIds(body.dependency_ids), inputRef: readOptionalString(body, 'input_ref'), outputRef: readOptionalString(body, 'output_ref') },
    );
    return c.json({ data: { stepId, runId, stepIndex: body.step_index, status: 'PENDING' }, error: null }, 201);
  });
}

async function handleSetStepStatus(c: Context, db: QueryDatabaseAdapter, logger: Logger): Promise<Response> {
  return withJsonAuth(c, logger, false, async (projectId, body) => {
    const runId = c.req.param('runId') ?? '';
    const stepId = c.req.param('stepId') ?? '';
    const status = readRequiredString(body, 'status') as Exclude<StepStatus, 'PENDING'>;
    if (!VALID_STEP_STATUSES.has(status)) throw new AgentStateError('INVALID_ARGS', `invalid step status: ${status}`);
    await new AgentPersistenceService(db).setStepStatus(stepId, runId, projectId, status);
    return c.json({ data: { stepId, runId, status }, error: null }, 200);
  });
}

async function handleRequestApproval(c: Context, db: QueryDatabaseAdapter, logger: Logger): Promise<Response> {
  return withJsonAuth(c, logger, false, async (projectId, body) => {
    const runId = c.req.param('runId') ?? '';
    await assertRunOwned(db, runId, projectId);
    const approvalId = await new AgentPersistenceService(db).requestApproval(
      runId, projectId, readRequiredString(body, 'action'), readRequiredString(body, 'scope'),
      readOptionalString(body, 'changeset_id'), readOptionalString(body, 'requested_user'),
    );
    return c.json({ data: { approvalId, runId, decision: 'PENDING' }, error: null }, 201);
  });
}

async function handleDecideApproval(c: Context, db: QueryDatabaseAdapter, logger: Logger): Promise<Response> {
  return withJsonAuth(c, logger, false, async (projectId, body) => {
    const approvalId = c.req.param('approvalId') ?? '';
    const decision = readRequiredString(body, 'decision') as 'APPROVED' | 'REJECTED';
    if (!VALID_DECISIONS.has(decision)) throw new AgentStateError('INVALID_ARGS', `invalid decision: ${decision}`);
    const { agentRunId } = await assertApprovalOwned(db, approvalId, projectId);
    const reqRunId = readOptionalString(body, 'run_id');
    if (reqRunId && reqRunId !== agentRunId) throw new AgentStateError('APPROVAL_NOT_FOUND', `approval ${approvalId}`);
    const jwtSub = (c.get('jwtPayload') as { sub?: string } | undefined)?.sub?.trim();
    const decidedBy = readOptionalString(body, 'decided_by') ?? (jwtSub || 'user');
    await new AgentPersistenceService(db).decideApproval(approvalId, agentRunId, projectId, decision, decidedBy);
    return c.json({ data: { approvalId, runId: agentRunId, decision, decidedBy }, error: null }, 200);
  });
}

/** Create Hono sub-router for /api/engine agent persistence & state recovery endpoints. */
export function createEngineAgentRoutes(deps: EngineAgentRouteDeps): Hono {
  const app = new Hono();
  const resolveDb = (): QueryDatabaseAdapter => (typeof deps.db === 'function' ? deps.db() : deps.db);
  const logger = deps.logger ?? pino({ name: 'engine-agent-routes' });
  app.post('/sessions', (c) => handleCreateSession(c, resolveDb(), logger));
  app.post('/runs', (c) => handleCreateRun(c, resolveDb(), logger));
  app.post('/runs/:runId/finish', (c) => handleFinishRun(c, resolveDb(), logger));
  app.get('/runs/:runId/resume', (c) => handleResumeRun(c, resolveDb(), logger));
  app.post('/runs/:runId/plans', (c) => handleSavePlan(c, resolveDb(), logger));
  app.patch('/runs/:runId/plans/:planId', (c) => handleSetPlanStatus(c, resolveDb(), logger));
  app.post('/runs/:runId/steps', (c) => handleAddStep(c, resolveDb(), logger));
  app.patch('/runs/:runId/steps/:stepId', (c) => handleSetStepStatus(c, resolveDb(), logger));
  app.post('/runs/:runId/approvals', (c) => handleRequestApproval(c, resolveDb(), logger));
  app.post('/approvals/:approvalId/decision', (c) => handleDecideApproval(c, resolveDb(), logger));
  return app;
}
