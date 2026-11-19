/**
 * SA4E-411 Wave 5 (Gap #5) — Client bridge for the approval-gated staged patch flow:
 * stage -> approvalGate -> decide(APPROVED|REJECTED) -> apply | discard.
 */

import { buildEngineAuthHeaders, type EngineSessionClientConfig, type EngineSessionPin } from './engine-session-client.js';

export interface StagedPatchInput {
  workspaceId?: string;
  baseCommitId?: string;
  baseRevision?: string;
  filePath: string;
  originalContentHash: string;
  diff: string;
  expectedNewHash: string;
  requestedBy?: string;
}

export interface StagedPatchStageResult { changeSetId: string; approvalId: string; status: string; filePath: string; }

export type PatchApprovalDecision =
  | 'APPROVED'
  | 'REJECTED'
  | { decision: 'APPROVED' | 'REJECTED'; decidedBy?: string; reason?: string };

export type PatchApprovalGate = (staged: StagedPatchStageResult) => PatchApprovalDecision | Promise<PatchApprovalDecision>;

export interface StagedPatchExecutionResult {
  ok: boolean;
  status: 'APPLIED' | 'DISCARDED' | 'FAILED';
  changeSetId?: string;
  approvalId?: string;
  newHash?: string;
  errorCode?: string;
  errorMessage?: string;
}

interface HttpJsonResult<T> { ok: boolean; status: number; data?: T; errorCode?: string; errorMessage?: string; }

const DEFAULT_TIMEOUT_MS = 10_000;

async function postEngineJson<T>(config: EngineSessionClientConfig, path: string, body: unknown): Promise<HttpJsonResult<T>> {
  const baseUrl = config.baseUrl.trim().replace(/\/+$/, '');
  const fetchImpl = config.fetchFn ?? globalThis.fetch;
  if (!baseUrl || typeof fetchImpl !== 'function') {
    return { ok: false, status: 0, errorCode: 'ENGINE_UNAVAILABLE', errorMessage: 'Engine client not configured' };
  }
  const timeoutMs = config.timeoutMs && config.timeoutMs > 0 ? config.timeoutMs : DEFAULT_TIMEOUT_MS;
  try {
    const res = await fetchImpl(`${baseUrl}${path}`, {
      method: 'POST', headers: await buildEngineAuthHeaders(config, true), body: JSON.stringify(body), signal: AbortSignal.timeout(timeoutMs),
    });
    const json = (await res.json().catch(() => null)) as { data?: T; error?: { code?: string; message?: string } } | null;
    if (res.ok && json?.data) return { ok: true, status: res.status, data: json.data };
    return { ok: false, status: res.status, data: json?.data, errorCode: json?.error?.code ?? `HTTP_${res.status}`, errorMessage: json?.error?.message ?? res.statusText };
  } catch (err) {
    return { ok: false, status: 0, errorCode: 'NETWORK_ERROR', errorMessage: err instanceof Error ? err.message : String(err) };
  }
}

async function askGateSafely(
  gate: PatchApprovalGate, staged: StagedPatchStageResult,
): Promise<{ decision: 'APPROVED' | 'REJECTED'; decidedBy?: string; reason?: string }> {
  try {
    const raw = await gate(staged);
    return typeof raw === 'string' ? { decision: raw } : raw;
  } catch (err) {
    return { decision: 'REJECTED', reason: err instanceof Error ? err.message : 'approval gate error' };
  }
}

function buildStageBody(pin: EngineSessionPin, input: StagedPatchInput): Record<string, unknown> {
  return {
    workspace_id: input.workspaceId ?? pin.repositoryId,
    base_commit_id: input.baseCommitId ?? pin.commitId,
    base_revision: input.baseRevision ?? pin.commitId,
    file_path: input.filePath,
    original_content_hash: input.originalContentHash,
    diff: input.diff,
    expected_new_hash: input.expectedNewHash,
    ...(input.requestedBy ? { requested_by: input.requestedBy } : {}),
  };
}

async function finalizePatchDecision(
  config: EngineSessionClientConfig, runId: string, changeSetId: string, approvalId: string,
  outcome: { decision: 'APPROVED' | 'REJECTED'; reason?: string },
): Promise<StagedPatchExecutionResult> {
  const encRun = encodeURIComponent(runId);
  const encCs = encodeURIComponent(changeSetId);
  if (outcome.decision === 'APPROVED') {
    const res = await postEngineJson<{ newHash?: string }>(config, `/api/engine/runs/${encRun}/patches/${encCs}/apply`, { approval_id: approvalId });
    return res.ok
      ? { ok: true, status: 'APPLIED', changeSetId, approvalId, newHash: res.data?.newHash }
      : { ok: false, status: 'FAILED', changeSetId, approvalId, errorCode: res.errorCode, errorMessage: res.errorMessage };
  }
  const res = await postEngineJson(config, `/api/engine/runs/${encRun}/patches/${encCs}/discard`, {
    reason: outcome.reason ?? 'rejected by approval gate',
  });
  return res.ok
    ? { ok: true, status: 'DISCARDED', changeSetId, approvalId }
    : { ok: false, status: 'FAILED', changeSetId, approvalId, errorCode: res.errorCode, errorMessage: res.errorMessage };
}

/** Execute stage -> approvalGate -> decide -> apply|discard against /api/engine. */
export async function executeStagedPatch(
  config: EngineSessionClientConfig,
  pin: EngineSessionPin | undefined,
  patchInput: StagedPatchInput,
  approvalGate: PatchApprovalGate,
): Promise<StagedPatchExecutionResult> {
  if (!pin?.runId) return { ok: false, status: 'FAILED', errorCode: 'RUN_ID_REQUIRED', errorMessage: 'Pinned runId required' };
  const encRun = encodeURIComponent(pin.runId);
  const staged = await postEngineJson<{ changeSetId?: string; approvalId?: string; status?: string }>(
    config, `/api/engine/runs/${encRun}/patches/stage`, buildStageBody(pin, patchInput),
  );
  if (!staged.ok || !staged.data?.changeSetId || !staged.data?.approvalId) {
    return { ok: false, status: 'FAILED', changeSetId: staged.data?.changeSetId, errorCode: staged.errorCode, errorMessage: staged.errorMessage };
  }
  const { changeSetId, approvalId, status = 'OPEN' } = staged.data;
  const choice = await askGateSafely(approvalGate, { changeSetId, approvalId, status, filePath: patchInput.filePath });
  const decided = await postEngineJson(config, `/api/engine/approvals/${encodeURIComponent(approvalId)}/decision`, {
    run_id: pin.runId, decision: choice.decision, ...(choice.decidedBy ? { decided_by: choice.decidedBy } : {}),
  });
  if (!decided.ok) {
    return { ok: false, status: 'FAILED', changeSetId, approvalId, errorCode: decided.errorCode, errorMessage: decided.errorMessage };
  }
  return finalizePatchDecision(config, pin.runId, changeSetId, approvalId, choice);
}
