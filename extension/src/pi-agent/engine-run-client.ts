/**
 * SA4E-411 Wave 6A (SA4E-416, SA4E-424) — Fail-open HTTP client for /api/engine
 * run lifecycle (/plans, /steps, /finish) and sandbox execution (/sandbox/exec).
 * Uses AbortSignal.timeout(3000) and Bearer auth; lifecycle helpers never throw.
 */

import { buildEngineAuthHeaders, type EngineSessionClientConfig } from './engine-session-client.js';

export type EngineStepStatus = 'RUNNING' | 'DONE' | 'FAILED' | 'SKIPPED';
export type EngineRunFinalStatus = 'COMPLETED' | 'FAILED' | 'CANCELLED';

export interface SaveEnginePlanInput { objective: string; acceptanceCriteria?: string; version?: number; }
export interface EnginePlanResult { planId: string; runId: string; version: number; status: string; }
export interface AddEngineStepInput {
  title: string; stepIndex?: number; planId?: string;
  dependencyIds?: string[]; inputRef?: string; outputRef?: string;
}
export interface EngineStepResult { stepId: string; runId: string; stepIndex: number; status: string; }
export interface UpdateEngineStepInput { status: EngineStepStatus; outputRef?: string; }
export interface EngineStepStatusResult { stepId: string; runId: string; status: string; }
export interface FinishEngineRunInput { status: EngineRunFinalStatus; reason?: string; }
export interface EngineFinishResult { runId: string; status: string; }
export interface SandboxExecPayload {
  executable: string; args?: string[]; cwd?: string; runId?: string;
  changeSetId?: string; networkHosts?: string[]; timeoutMs?: number;
}
export interface SandboxExecData { exitCode: number; stdout: string; stderr: string; executionRunId?: string; }
export interface SandboxExecClientResult {
  ok: boolean; status: number; data?: SandboxExecData; errorCode?: string; errorMessage?: string;
}

interface JsonResponse<T> { ok: boolean; status: number; data?: T; errorCode?: string; errorMessage?: string; }

const DEFAULT_TIMEOUT_MS = 3_000;
const isNonEmpty = (v: unknown): v is string => typeof v === 'string' && v.trim().length > 0;

async function sendEngineJson<T>(
  config: EngineSessionClientConfig, method: 'POST' | 'PATCH', path: string, body: unknown, timeoutOverride?: number,
): Promise<JsonResponse<T>> {
  const baseUrl = config.baseUrl.trim().replace(/\/+$/, '');
  const fetchImpl = config.fetchFn ?? globalThis.fetch;
  if (!baseUrl || typeof fetchImpl !== 'function') {
    return { ok: false, status: 0, errorCode: 'ENGINE_UNAVAILABLE', errorMessage: 'Engine client not configured' };
  }
  const timeoutMs = timeoutOverride && timeoutOverride > 0
    ? timeoutOverride : (config.timeoutMs && config.timeoutMs > 0 ? config.timeoutMs : DEFAULT_TIMEOUT_MS);
  try {
    const res = await fetchImpl(`${baseUrl}${path}`, {
      method, headers: await buildEngineAuthHeaders(config, true), body: JSON.stringify(body), signal: AbortSignal.timeout(timeoutMs),
    });
    const json = (await res.json().catch(() => null)) as { data?: T; error?: { code?: string; message?: string } } | null;
    if (res.ok && json?.data) return { ok: true, status: res.status, data: json.data };
    return { ok: false, status: res.status, errorCode: json?.error?.code ?? `HTTP_${res.status}`, errorMessage: json?.error?.message ?? res.statusText };
  } catch (err) {
    return { ok: false, status: 0, errorCode: 'NETWORK_ERROR', errorMessage: err instanceof Error ? err.message : String(err) };
  }
}

/** POST /api/engine/runs/:runId/plans — persist plan objective (fail-open). */
export async function saveEnginePlan(
  config: EngineSessionClientConfig, runId: string, input: SaveEnginePlanInput,
): Promise<EnginePlanResult | undefined> {
  if (!isNonEmpty(runId) || !isNonEmpty(input.objective)) return undefined;
  const body = {
    objective: input.objective,
    ...(input.acceptanceCriteria ? { acceptance_criteria: input.acceptanceCriteria } : {}),
    ...(input.version !== undefined ? { version: input.version } : {}),
  };
  const res = await sendEngineJson<EnginePlanResult>(config, 'POST', `/api/engine/runs/${encodeURIComponent(runId.trim())}/plans`, body);
  return res.ok && isNonEmpty(res.data?.planId) ? res.data : undefined;
}

/** POST /api/engine/runs/:runId/steps — record a run step (fail-open). */
export async function addEngineStep(
  config: EngineSessionClientConfig, runId: string, input: AddEngineStepInput,
): Promise<EngineStepResult | undefined> {
  if (!isNonEmpty(runId) || !isNonEmpty(input.title)) return undefined;
  const stepIndex = typeof input.stepIndex === 'number' && Number.isInteger(input.stepIndex) && input.stepIndex >= 0 ? input.stepIndex : 0;
  const body = {
    step_index: stepIndex, title: input.title, input_ref: input.inputRef ?? input.title,
    ...(input.planId ? { plan_id: input.planId } : {}),
    ...(input.dependencyIds ? { dependency_ids: input.dependencyIds } : {}),
    ...(input.outputRef ? { output_ref: input.outputRef } : {}),
  };
  const res = await sendEngineJson<EngineStepResult>(config, 'POST', `/api/engine/runs/${encodeURIComponent(runId.trim())}/steps`, body);
  return res.ok && isNonEmpty(res.data?.stepId) ? res.data : undefined;
}

/** PATCH /api/engine/runs/:runId/steps/:stepId — update step status (fail-open). */
export async function updateEngineStep(
  config: EngineSessionClientConfig, runId: string, stepId: string, input: UpdateEngineStepInput,
): Promise<EngineStepStatusResult | undefined> {
  if (!isNonEmpty(runId) || !isNonEmpty(stepId)) return undefined;
  const body = { status: input.status, ...(input.outputRef ? { output_ref: input.outputRef } : {}) };
  const path = `/api/engine/runs/${encodeURIComponent(runId.trim())}/steps/${encodeURIComponent(stepId.trim())}`;
  const res = await sendEngineJson<EngineStepStatusResult>(config, 'PATCH', path, body);
  return res.ok && res.data ? res.data : undefined;
}

/** POST /api/engine/runs/:runId/finish — finalize an agent run (fail-open). */
export async function finishEngineRun(
  config: EngineSessionClientConfig, runId: string, input: FinishEngineRunInput,
): Promise<EngineFinishResult | undefined> {
  if (!isNonEmpty(runId)) return undefined;
  const body = { status: input.status, ...(input.reason ? { reason: input.reason } : {}) };
  const res = await sendEngineJson<EngineFinishResult>(config, 'POST', `/api/engine/runs/${encodeURIComponent(runId.trim())}/finish`, body);
  return res.ok && res.data ? res.data : undefined;
}

/** POST /api/engine/sandbox/exec — execute allowlisted command in backend sandbox (fail-closed status). */
export async function execEngineSandbox(
  config: EngineSessionClientConfig, payload: SandboxExecPayload,
): Promise<SandboxExecClientResult> {
  if (!isNonEmpty(payload.executable)) {
    return { ok: false, status: 400, errorCode: 'INVALID_ARGS', errorMessage: 'executable is required' };
  }
  const body = {
    executable: payload.executable,
    ...(payload.args ? { args: payload.args } : {}),
    ...(payload.cwd ? { cwd: payload.cwd } : {}),
    ...(payload.runId ? { run_id: payload.runId } : {}),
    ...(payload.changeSetId ? { change_set_id: payload.changeSetId } : {}),
    ...(payload.networkHosts ? { network_hosts: payload.networkHosts } : {}),
    ...(payload.timeoutMs !== undefined ? { timeout_ms: payload.timeoutMs } : {}),
  };
  return sendEngineJson<SandboxExecData>(config, 'POST', '/api/engine/sandbox/exec', body, payload.timeoutMs);
}
