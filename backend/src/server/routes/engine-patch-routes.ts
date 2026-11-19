/**
 * SA4E-411 Wave 5 (Gap #5) — Safe Write Path (Staged Patch + Sandbox) HTTP routes.
 * Mounted under /api/engine (inherits jwtAuthStrict from HttpRouteRegistrar).
 * Publishes durable SSE events (APPROVAL_REQUESTED / PATCH_APPLIED / PATCH_DISCARDED)
 * via SseEventTransport without duplicating AgentPersistenceService events.
 */

import { Hono, type Context } from 'hono';
import pino, { type Logger } from 'pino';
import type { QueryDatabaseAdapter } from '../../database/adapters/DatabaseAdapter.js';
import { getWorkspacePath } from '../../config/index.js';
import { SseEventTransport } from '../../engine/agent/sse-stream.js';
import { createFsPatchIo } from '../../engine/security/fs-patch-io.js';
import { PatchProtocol, type StructuredPatch } from '../../engine/security/patch-protocol.js';
import { StagedPatchWorkflow } from '../../engine/security/staged-patch.js';
import {
  assertRunOwned, extractProjectId, invalidBodyResponse, parseJsonBody,
  projectRequiredResponse, readOptionalString, readRequiredString,
} from './engine-agent-helpers.js';
import {
  mapApplyRejectionStatus, mapPatchRouteError, recordSandboxExecution,
  resolveRunCommitId, runSandboxCommand, validateSandboxInput,
} from './engine-patch-helpers.js';

export interface EnginePatchRouteDeps {
  db: QueryDatabaseAdapter | (() => QueryDatabaseAdapter);
  workspaceRoot?: string | (() => string);
  workspaceId?: string;
  logger?: Logger;
}

interface ResolvedDeps {
  db: QueryDatabaseAdapter;
  workspaceRoot: string;
  workspaceId?: string;
  logger: Logger;
}

function makeWorkflow(db: QueryDatabaseAdapter, workspaceRoot: string, workspaceId: string): StagedPatchWorkflow {
  const io = createFsPatchIo(workspaceRoot, workspaceId);
  return new StagedPatchWorkflow(db, new PatchProtocol(io), io);
}

async function withPatchAuth(
  c: Context, logger: Logger, allowEmpty: boolean,
  fn: (projectId: string, body: Record<string, unknown>) => Promise<Response>,
): Promise<Response> {
  const projectId = extractProjectId(c);
  if (!projectId) return projectRequiredResponse(c);
  const body = await parseJsonBody(c, allowEmpty);
  if (!body) return invalidBodyResponse(c);
  try { return await fn(projectId, body); } catch (err) { return mapPatchRouteError(c, err, logger); }
}

async function parseStagePatch(
  db: QueryDatabaseAdapter, runId: string, projectId: string, body: Record<string, unknown>,
): Promise<{ baseCommitId: string; patch: StructuredPatch }> {
  const sessionCommit = await resolveRunCommitId(db, runId, projectId);
  const baseCommitId = readOptionalString(body, 'base_commit_id') ?? sessionCommit;
  const baseRevision = readOptionalString(body, 'base_revision') ?? baseCommitId;
  return {
    baseCommitId,
    patch: {
      workspaceId: readOptionalString(body, 'workspace_id') ?? projectId,
      baseRevision,
      filePath: readRequiredString(body, 'file_path'),
      originalContentHash: readRequiredString(body, 'original_content_hash'),
      diff: readRequiredString(body, 'diff'),
      expectedNewHash: readRequiredString(body, 'expected_new_hash'),
    },
  };
}

async function notifyStagedApproval(
  db: QueryDatabaseAdapter, runId: string, projectId: string,
  changeSetId: string, approvalId: string | null, filePath: string, requestedBy?: string,
): Promise<void> {
  if (requestedBy && approvalId) {
    await db.runAsync(
      `UPDATE approval_request SET requested_user = ? WHERE id = ? AND project_id = ?`,
      [requestedBy, approvalId, projectId],
    );
  }
  await new SseEventTransport(db).publish(runId, projectId, 'APPROVAL_REQUESTED', { changeSetId, approvalId, filePath });
}

async function handleStagePatch(c: Context, d: ResolvedDeps): Promise<Response> {
  return withPatchAuth(c, d.logger, false, async (projectId, body) => {
    const runId = c.req.param('runId') ?? '';
    await assertRunOwned(d.db, runId, projectId);
    const { baseCommitId, patch } = await parseStagePatch(d.db, runId, projectId, body);
    const rec = await makeWorkflow(d.db, d.workspaceRoot, d.workspaceId ?? patch.workspaceId).stage(runId, projectId, baseCommitId, patch);
    if (!rec.valid) {
      return c.json({
        data: { changeSetId: rec.changeSetId, approvalId: null, executionRunId: rec.executionRunId, status: 'DISCARDED', valid: false },
        error: { code: rec.rejection ?? 'PATCH_REJECTED', message: rec.detail ?? 'Patch rejected at stage' },
      }, 422);
    }
    await notifyStagedApproval(d.db, runId, projectId, rec.changeSetId, rec.approvalId, patch.filePath, readOptionalString(body, 'requested_by'));
    return c.json({
      data: { changeSetId: rec.changeSetId, approvalId: rec.approvalId, executionRunId: rec.executionRunId, status: 'OPEN', valid: true },
      error: null,
    }, 201);
  });
}

async function lookupApplyIds(
  db: QueryDatabaseAdapter, changeSetId: string, runId: string, projectId: string, explicitApproval?: string,
): Promise<{ approvalId: string; stagedWorkspaceId?: string } | null> {
  const cs = await db.getAsync<{ id: string }>(
    `SELECT id FROM change_set WHERE id = ? AND agent_run_id = ? AND project_id = ?`, [changeSetId, runId, projectId],
  );
  if (!cs) return null;
  const staged = await db.getAsync<{ workspace_id: string }>(`SELECT workspace_id FROM staged_patch WHERE change_set_id = ?`, [changeSetId]);
  const approvalId = explicitApproval ?? (await db.getAsync<{ id: string }>(
    `SELECT id FROM approval_request WHERE proposed_changeset_id = ? AND agent_run_id = ? AND project_id = ? ORDER BY decision_time DESC NULLS LAST, id DESC LIMIT 1`,
    [changeSetId, runId, projectId],
  ))?.id ?? '';
  return { approvalId, stagedWorkspaceId: staged?.workspace_id };
}

async function handleApplyPatch(c: Context, d: ResolvedDeps): Promise<Response> {
  return withPatchAuth(c, d.logger, true, async (projectId, body) => {
    const runId = c.req.param('runId') ?? '';
    const changeSetId = c.req.param('changeSetId') ?? '';
    await assertRunOwned(d.db, runId, projectId);
    const ids = await lookupApplyIds(d.db, changeSetId, runId, projectId, readOptionalString(body, 'approval_id'));
    if (!ids) return c.json({ data: null, error: { code: 'CHANGE_SET_NOT_FOUND', message: changeSetId } }, 404);
    const wsId = readOptionalString(body, 'workspace_id') ?? d.workspaceId ?? ids.stagedWorkspaceId ?? projectId;
    const outcome = await makeWorkflow(d.db, d.workspaceRoot, wsId).applyAfterApproval(changeSetId, ids.approvalId, projectId);
    if (!outcome.applied) {
      return c.json(
        { data: null, error: { code: outcome.rejected ?? 'APPLY_FAILED', message: outcome.detail ?? 'Apply rejected' } },
        mapApplyRejectionStatus(outcome.rejected),
      );
    }
    await new SseEventTransport(d.db).publish(runId, projectId, 'PATCH_APPLIED', { changeSetId, newHash: outcome.newHash });
    return c.json({ data: { changeSetId, status: 'APPLIED', applied: true, newHash: outcome.newHash }, error: null }, 200);
  });
}

async function handleDiscardPatch(c: Context, d: ResolvedDeps): Promise<Response> {
  return withPatchAuth(c, d.logger, true, async (projectId, body) => {
    const runId = c.req.param('runId') ?? '';
    const changeSetId = c.req.param('changeSetId') ?? '';
    await assertRunOwned(d.db, runId, projectId);
    const cs = await d.db.getAsync<{ status: string }>(
      `SELECT status FROM change_set WHERE id = ? AND agent_run_id = ? AND project_id = ?`, [changeSetId, runId, projectId],
    );
    if (!cs) return c.json({ data: null, error: { code: 'CHANGE_SET_NOT_FOUND', message: changeSetId } }, 404);
    if (cs.status !== 'OPEN') {
      const code = cs.status === 'APPLIED' ? 'ALREADY_APPLIED' : 'DISCARDED';
      return c.json({ data: null, error: { code, message: `change_set ${changeSetId} is ${cs.status}` } }, 409);
    }
    const reason = readOptionalString(body, 'reason') ?? 'discarded';
    await makeWorkflow(d.db, d.workspaceRoot, d.workspaceId ?? projectId)
      .discard({ changeSetId, approvalId: null, executionRunId: '', valid: true }, runId, projectId, reason);
    await new SseEventTransport(d.db).publish(runId, projectId, 'PATCH_DISCARDED', { changeSetId, reason });
    return c.json({ data: { changeSetId, status: 'DISCARDED', reason }, error: null }, 200);
  });
}

async function handleSandboxExec(c: Context, d: ResolvedDeps): Promise<Response> {
  return withPatchAuth(c, d.logger, false, async (projectId, body) => {
    const req = validateSandboxInput(body, d.workspaceRoot);
    if (req.runId) await assertRunOwned(d.db, req.runId, projectId);
    const res = await runSandboxCommand(req.vec, req.cwd, req.timeoutMs);
    const executionRunId = req.runId
      ? await recordSandboxExecution(d.db, projectId, req.runId, req.changeSetId, req.vec, res.exitCode)
      : undefined;
    return c.json({ data: { ...res, ...(executionRunId ? { executionRunId } : {}) }, error: null }, 200);
  });
}

/** Create Hono sub-router for /api/engine staged patch & sandbox endpoints. */
export function createEnginePatchRoutes(deps: EnginePatchRouteDeps): Hono {
  const app = new Hono();
  const logger = deps.logger ?? pino({ name: 'engine-patch-routes' });
  const resolve = (): ResolvedDeps => ({
    db: typeof deps.db === 'function' ? deps.db() : deps.db,
    workspaceRoot: typeof deps.workspaceRoot === 'function' ? deps.workspaceRoot() : (deps.workspaceRoot ?? getWorkspacePath()),
    workspaceId: deps.workspaceId,
    logger,
  });
  app.post('/runs/:runId/patches/stage', (c) => handleStagePatch(c, resolve()));
  app.post('/runs/:runId/patches/:changeSetId/apply', (c) => handleApplyPatch(c, resolve()));
  app.post('/runs/:runId/patches/:changeSetId/discard', (c) => handleDiscardPatch(c, resolve()));
  app.post('/sandbox/exec', (c) => handleSandboxExec(c, resolve()));
  return app;
}
