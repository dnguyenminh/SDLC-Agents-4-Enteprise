/**
 * SA4E-411 Wave 5 (Gap #5) — error mapping + run-commit resolution helpers.
 *
 * SA4E-445: sandbox exec moved to the CLIENT (extension). The backend sandbox
 * validation/execution helpers (validateSandboxInput / runSandboxCommand /
 * recordSandboxExecution / resolveExecutableForPlatform) were removed — nothing
 * calls them anymore. Only the staged-patch error mapping + run-commit helpers
 * remain (used by the patch routes).
 */

import type { Context } from 'hono';
import type { Logger } from 'pino';
import type { QueryDatabaseAdapter } from '../../database/adapters/DatabaseAdapter.js';
import { AgentStateError } from '../../engine/agent/agent-state-guard.js';
import { PatchDiffError } from '../../engine/security/fs-patch-io.js';
import { SandboxViolationError } from '../../engine/security/sandbox.js';
import type { ApplyRejection } from '../../engine/security/staged-patch.js';
import { mapAgentError } from './engine-agent-helpers.js';

/** Resolve the session's pinned commit_id for an owned agent_run. */
export async function resolveRunCommitId(db: QueryDatabaseAdapter, runId: string, projectId: string): Promise<string> {
  const row = await db.getAsync<{ commit_id: string }>(
    `SELECT s.commit_id FROM agent_run r JOIN chat_session s ON s.id = r.chat_session_id WHERE r.id = ? AND r.project_id = ?`,
    [runId, projectId],
  );
  if (!row) throw new AgentStateError('RUN_NOT_FOUND', `agent_run ${runId}`);
  return row.commit_id;
}

/** Map ApplyRejection codes to REST HTTP status codes. */
export function mapApplyRejectionStatus(rejected?: ApplyRejection): 400 | 403 | 404 | 409 {
  if (rejected === 'NOT_APPROVED' || rejected === 'APPROVAL_MISMATCH') return 403;
  if (rejected === 'STALE_BASE' || rejected === 'ALREADY_APPLIED' || rejected === 'DISCARDED') return 409;
  if (rejected === 'CHANGE_SET_NOT_FOUND' || rejected === 'PATCH_NOT_STAGED') return 404;
  return 400;
}

/** Map sandbox, diff, and agent errors to structured JSON HTTP responses. */
export function mapPatchRouteError(c: Context, err: unknown, logger: Logger): Response {
  if (err instanceof SandboxViolationError) return c.json({ data: null, error: { code: err.rule, message: err.message } }, 403);
  if (err instanceof PatchDiffError) return c.json({ data: null, error: { code: err.code, message: err.message } }, 422);
  return mapAgentError(c, err, logger);
}