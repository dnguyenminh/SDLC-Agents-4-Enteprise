/**
 * SA4E-416 — Non-fatal audit writer hook for Engine HTTP routes & MCP core tools.
 * Resolves explicit `run_id` or latest RUNNING `agent_run` of `session_id`, then
 * writes `agent_tool_execution` and `retrieval_evidence` via AgentPersistenceService.
 */

import type { Logger } from 'pino';
import type { QueryDatabaseAdapter } from '../../database/adapters/DatabaseAdapter.js';
import { AgentPersistenceService } from '../../engine/agent/agent-persistence.js';

export interface ToolAuditInput {
  sessionId: string;
  snapshotId: string;
  toolName: string;
  projectId?: string;
  runId?: string;
  stepId?: string;
  argsRef: Record<string, unknown>;
  query?: string;
  evidenceIds?: string[];
  logger?: Logger;
}

interface ActiveRunRow { id: string; project_id: string; }

export function readOptionalAuditId(raw: Record<string, unknown>, key: string): string | undefined {
  const val = raw[key];
  return typeof val === 'string' && val.trim() ? val.trim() : undefined;
}

async function resolveActiveRun(db: QueryDatabaseAdapter, input: ToolAuditInput): Promise<ActiveRunRow | null> {
  const proj = input.projectId ? ' AND project_id = ?' : '';
  if (input.runId) {
    const params = input.projectId ? [input.runId, input.sessionId, input.projectId] : [input.runId, input.sessionId];
    return (await db.getAsync<ActiveRunRow>(`SELECT id, project_id FROM agent_run WHERE id = ? AND chat_session_id = ?${proj}`, params)) ?? null;
  }
  const params = input.projectId ? [input.sessionId, input.projectId] : [input.sessionId];
  return (await db.getAsync<ActiveRunRow>(
    `SELECT id, project_id FROM agent_run WHERE chat_session_id = ? AND status = 'RUNNING'${proj} ORDER BY started_at DESC, id DESC LIMIT 1`,
    params,
  )) ?? null;
}

function compactArgsRef(args: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(args)) {
    if (typeof v === 'string') out[k] = v.length > 256 ? `${v.slice(0, 253)}...` : v;
    else if (typeof v === 'number' || typeof v === 'boolean') out[k] = v;
  }
  return out;
}

function boundEvidenceRefs(ids: string[]): string[] {
  const out: string[] = [];
  let chars = 2;
  for (const id of ids) {
    if (chars + id.length + 4 > 1900) break;
    out.push(id);
    chars += id.length + 4;
  }
  return out;
}

/** Non-fatal audit write: recordToolExecution + recordEvidence (when evidenceIds present). */
export async function recordEngineToolAudit(db: QueryDatabaseAdapter, input: ToolAuditInput): Promise<void> {
  try {
    const run = await resolveActiveRun(db, input);
    if (!run) return;
    const svc = new AgentPersistenceService(db);
    await svc.recordToolExecution(run.id, run.project_id, input.stepId ?? null, input.toolName, compactArgsRef(input.argsRef));
    const refs = input.evidenceIds?.length ? boundEvidenceRefs(input.evidenceIds) : [];
    if (refs.length > 0) {
      await svc.recordEvidence(run.id, run.project_id, input.snapshotId, (input.query ?? input.toolName).slice(0, 500), refs);
    }
  } catch (err) {
    input.logger?.warn({ err, toolName: input.toolName }, '[engine-audit] non-fatal audit write skipped');
  }
}
