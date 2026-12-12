/**
 * SA4E-411 Wave 2 (Gap #2) — Tenant-scoped helpers for /api/engine agent routes.
 */

import type { Context } from 'hono';
import type { Logger } from 'pino';
import type { QueryDatabaseAdapter } from '../../database/adapters/DatabaseAdapter.js';
import { AgentStateError } from '../../engine/agent/agent-state-guard.js';
import { PayloadTooLargeError } from '../../engine/agent/agent-event-log.js';

export interface ResolvedSnapshot {
  snapshotId: string;
  repositoryId: string;
  commitId: string;
}

interface SnapshotRow {
  id: string;
  repository_id: string;
  commit_id: string;
  status?: string;
}

const NOT_FOUND_CODES = new Set([
  'NO_READY_SNAPSHOT', 'SNAPSHOT_NOT_FOUND', 'SESSION_NOT_FOUND',
  'RUN_NOT_FOUND', 'PLAN_NOT_FOUND', 'STEP_NOT_FOUND',
  'APPROVAL_NOT_FOUND', 'CHANGE_SET_NOT_FOUND',
]);
const CONFLICT_CODES = new Set(['APPROVAL_ALREADY_DECIDED', 'RUN_NOT_RUNNING', 'INVALID_TRANSITION']);
const BAD_REQUEST_CODES = new Set(['INVALID_ARGS', 'SNAPSHOT_NOT_READY', 'SNAPSHOT_REPOSITORY_MISMATCH']);

const toResolved = (row: SnapshotRow): ResolvedSnapshot => ({
  snapshotId: row.id,
  repositoryId: row.repository_id,
  commitId: row.commit_id,
});

/** Extract authenticated projectId from JWT projectContext middleware. */
export function extractProjectId(c: Context): string | null {
  const pid = ((c.get('projectContext') as { projectId?: string } | undefined)?.projectId ?? '').trim();
  return pid.length > 0 ? pid : null;
}

/** Standard 400 error when project context is missing. */
export function projectRequiredResponse(c: Context): Response {
  return c.json({ data: null, error: { code: 'PROJECT_ID_REQUIRED', message: 'Authenticated project context required' } }, 400);
}

/** Safely parse a JSON object request body (rejects arrays and malformed JSON). */
export async function parseJsonBody(c: Context, allowEmpty = false): Promise<Record<string, unknown> | null> {
  const raw = await c.req.text().catch(() => '');
  if (!raw.trim()) return allowEmpty ? {} : null;
  try {
    const parsed: unknown = JSON.parse(raw);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

/** Standard 400 error for invalid JSON request bodies. */
export function invalidBodyResponse(c: Context): Response {
  return c.json({ data: null, error: { code: 'INVALID_BODY', message: 'JSON object body required' } }, 400);
}

/** Read a required non-empty trimmed string field or throw INVALID_ARGS. */
export function readRequiredString(body: Record<string, unknown>, key: string): string {
  const val = body[key];
  if (typeof val !== 'string' || !val.trim()) throw new AgentStateError('INVALID_ARGS', `${key} is required`);
  return val.trim();
}

/** Read an optional non-empty trimmed string field. */
export function readOptionalString(body: Record<string, unknown>, key: string): string | undefined {
  const val = body[key];
  if (val === undefined || val === null) return undefined;
  if (typeof val !== 'string') throw new AgentStateError('INVALID_ARGS', `${key} must be a string`);
  return val.trim() || undefined;
}

async function resolveExplicitSnapshot(
  db: QueryDatabaseAdapter, projectId: string, snapshotId: string, repositoryId?: string,
): Promise<ResolvedSnapshot> {
  const row = await db.getAsync<SnapshotRow>(
    `SELECT id, repository_id, commit_id, status FROM code_index_snapshot WHERE id = ? AND project_id = ?`,
    [snapshotId, projectId],
  );
  if (!row) throw new AgentStateError('SNAPSHOT_NOT_FOUND', `snapshot ${snapshotId} not found`);
  if (row.status !== 'READY') throw new AgentStateError('SNAPSHOT_NOT_READY', `snapshot ${snapshotId} is ${row.status}`);
  if (repositoryId && row.repository_id !== repositoryId) {
    throw new AgentStateError('SNAPSHOT_REPOSITORY_MISMATCH', `snapshot ${snapshotId} belongs to ${row.repository_id}`);
  }
  return toResolved(row);
}

async function findRefReadySnapshot(
  db: QueryDatabaseAdapter, projectId: string, repositoryId?: string,
): Promise<ResolvedSnapshot | null> {
  const clause = repositoryId ? ' AND r.repository_id = ?' : '';
  const params = repositoryId ? [projectId, projectId, repositoryId] : [projectId, projectId];
  const row = await db.getAsync<SnapshotRow>(
    `SELECT s.id, s.repository_id, s.commit_id
     FROM repository_ref_index_state r
     JOIN code_index_snapshot s ON s.id = r.active_code_index_snapshot_id
     WHERE r.project_id = ? AND s.project_id = ? AND s.status = 'READY'${clause}
     ORDER BY r.generation DESC, r.updated_at DESC LIMIT 1`,
    params,
  );
  return row ? toResolved(row) : null;
}

async function findFallbackReadySnapshot(
  db: QueryDatabaseAdapter, projectId: string, repositoryId?: string,
): Promise<ResolvedSnapshot | null> {
  const clause = repositoryId ? ' AND repository_id = ?' : '';
  const params = repositoryId ? [projectId, repositoryId] : [projectId];
  const row = await db.getAsync<SnapshotRow>(
    `SELECT id, repository_id, commit_id FROM code_index_snapshot
     WHERE project_id = ? AND status = 'READY'${clause}
     ORDER BY created_at DESC, id DESC LIMIT 1`,
    params,
  );
  return row ? toResolved(row) : null;
}

/** Verify an explicit READY snapshot or auto-resolve the latest READY snapshot for projectId. */
export async function resolveReadySnapshot(
  db: QueryDatabaseAdapter, projectId: string, opts: { repositoryId?: string; indexSnapshotId?: string },
): Promise<ResolvedSnapshot | null> {
  if (opts.indexSnapshotId) return resolveExplicitSnapshot(db, projectId, opts.indexSnapshotId, opts.repositoryId);
  return (await findRefReadySnapshot(db, projectId, opts.repositoryId))
    ?? (await findFallbackReadySnapshot(db, projectId, opts.repositoryId));
}

/** Verify chat_session exists and belongs to projectId. */
export async function assertSessionOwned(db: QueryDatabaseAdapter, sessionId: string, projectId: string): Promise<void> {
  const row = await db.getAsync<{ id: string }>(
    `SELECT id FROM chat_session WHERE id = ? AND project_id = ?`, [sessionId, projectId],
  );
  if (!row) throw new AgentStateError('SESSION_NOT_FOUND', `chat_session ${sessionId}`);
}

/** Verify agent_run exists and belongs to projectId. */
export async function assertRunOwned(db: QueryDatabaseAdapter, runId: string, projectId: string): Promise<void> {
  const row = await db.getAsync<{ id: string }>(
    `SELECT id FROM agent_run WHERE id = ? AND project_id = ?`, [runId, projectId],
  );
  if (!row) throw new AgentStateError('RUN_NOT_FOUND', `agent_run ${runId}`);
}

/** Verify approval_request exists and belongs to projectId; return its owning agent_run_id. */
export async function assertApprovalOwned(
  db: QueryDatabaseAdapter, approvalId: string, projectId: string,
): Promise<{ agentRunId: string }> {
  const row = await db.getAsync<{ agent_run_id: string }>(
    `SELECT agent_run_id FROM approval_request WHERE id = ? AND project_id = ?`, [approvalId, projectId],
  );
  if (!row) throw new AgentStateError('APPROVAL_NOT_FOUND', `approval_request ${approvalId}`);
  return { agentRunId: row.agent_run_id };
}

/** Map agent persistence / validation errors to consistent HTTP status codes. */
export function mapAgentError(c: Context, err: unknown, logger: Logger): Response {
  if (err instanceof PayloadTooLargeError) {
    return c.json({ data: null, error: { code: 'PAYLOAD_TOO_LARGE', message: err.message } }, 400);
  }
  if (err instanceof AgentStateError) {
    const status = NOT_FOUND_CODES.has(err.code) ? 404
      : CONFLICT_CODES.has(err.code) ? 409
      : BAD_REQUEST_CODES.has(err.code) ? 400 : 400;
    return c.json({ data: null, error: { code: err.code, message: err.message } }, status);
  }
  const message = err instanceof Error ? err.message : String(err);
  logger.error({ err }, '[engine-agent-routes] handler failed');
  return c.json({ data: null, error: { code: 'INTERNAL_ERROR', message } }, 500);
}
