/**
 * SA4E-411 Wave 2 (Gap #2) — Fail-open HTTP client for /api/engine session, run,
 * resume, and repo-map endpoints. Never throws: offline/401/404/500/timeout all
 * return undefined so chat sessions never break when backend is unavailable.
 */

export interface EngineSessionPin {
  sessionId: string;
  repositoryId: string;
  commitId: string;
  indexSnapshotId: string;
  runId?: string;
}

export interface EngineSessionClientConfig {
  baseUrl: string;
  getAuthToken?: () => string | undefined | Promise<string | undefined>;
  projectId?: string;
  getProjectId?: () => string | undefined | Promise<string | undefined>;
  fetchFn?: typeof fetch;
  timeoutMs?: number;
}

export interface CreateEngineSessionInput {
  repository_id?: string;
  index_snapshot_id?: string;
  model_config_snapshot?: unknown;
}

export interface EngineRunCreated { runId: string; sessionId: string; status: string; }
export interface EngineResumePayload { state: Record<string, unknown>; summary: Record<string, unknown>; }
export interface EngineRepoMapOptions { query?: string; tokenBudget?: number; symbolsPerFile?: number; }
export interface EngineRepoMapResult { map: string; tokenCount: number; fileCount: number; truncated: boolean; }

const DEFAULT_TIMEOUT_MS = 3_000;
const isNonEmpty = (v: unknown): v is string => typeof v === 'string' && v.trim().length > 0;

function normalizeBaseUrl(raw: string): string | undefined {
  const trimmed = raw.trim().replace(/\/+$/, '');
  return trimmed.length > 0 ? trimmed : undefined;
}

async function resolveProjectIdHeader(config: EngineSessionClientConfig): Promise<string | undefined> {
  try {
    const dynamicPid = await config.getProjectId?.();
    if (isNonEmpty(dynamicPid)) return dynamicPid.trim();
  } catch { /* Fail-open: fall back to static projectId. */ }
  return isNonEmpty(config.projectId) ? config.projectId.trim() : undefined;
}

/** Shared fail-open header builder (Authorization + X-Project-Id) for /api/engine clients. */
export async function buildEngineAuthHeaders(
  config: EngineSessionClientConfig,
  hasBody = false,
): Promise<Record<string, string>> {
  const headers: Record<string, string> = hasBody ? { 'Content-Type': 'application/json' } : {};
  try {
    const token = await config.getAuthToken?.();
    if (isNonEmpty(token)) headers.Authorization = `Bearer ${token.trim()}`;
  } catch { /* Fail-open: omit Authorization if token provider throws. */ }
  const pid = await resolveProjectIdHeader(config);
  if (pid) headers['X-Project-Id'] = pid;
  return headers;
}

async function engineRequest<T>(
  config: EngineSessionClientConfig, method: 'GET' | 'POST', path: string, body?: unknown,
): Promise<T | undefined> {
  const baseUrl = normalizeBaseUrl(config.baseUrl);
  const fetchImpl = config.fetchFn ?? globalThis.fetch;
  if (!baseUrl || typeof fetchImpl !== 'function') return undefined;
  const timeoutMs = config.timeoutMs && config.timeoutMs > 0 ? config.timeoutMs : DEFAULT_TIMEOUT_MS;
  try {
    const res = await fetchImpl(`${baseUrl}${path}`, {
      method,
      headers: await buildEngineAuthHeaders(config, body !== undefined),
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) return undefined;
    const json = (await res.json()) as { data?: T } | null;
    return json && typeof json === 'object' && json.data ? json.data : undefined;
  } catch { return undefined; }
}

/** POST /api/engine/sessions — pin session to explicit or latest READY snapshot. */
export async function createEngineSession(
  config: EngineSessionClientConfig, input: CreateEngineSessionInput = {},
): Promise<EngineSessionPin | undefined> {
  const data = await engineRequest<EngineSessionPin>(config, 'POST', '/api/engine/sessions', input);
  if (!data || !isNonEmpty(data.sessionId) || !isNonEmpty(data.repositoryId)
    || !isNonEmpty(data.commitId) || !isNonEmpty(data.indexSnapshotId)) {
    return undefined;
  }
  return {
    sessionId: data.sessionId, repositoryId: data.repositoryId,
    commitId: data.commitId, indexSnapshotId: data.indexSnapshotId,
  };
}

/** POST /api/engine/runs — start a durable agent_run under a pinned session. */
export async function createEngineRun(
  config: EngineSessionClientConfig, sessionId: string, metadata?: Record<string, unknown>,
): Promise<EngineRunCreated | undefined> {
  if (!isNonEmpty(sessionId)) return undefined;
  const payload = metadata ? { session_id: sessionId, metadata } : { session_id: sessionId };
  const data = await engineRequest<EngineRunCreated>(config, 'POST', '/api/engine/runs', payload);
  if (!data || !isNonEmpty(data.runId) || !isNonEmpty(data.sessionId)) return undefined;
  return { runId: data.runId, sessionId: data.sessionId, status: data.status || 'RUNNING' };
}

/** GET /api/engine/runs/:runId/resume — reconstruct durable run state + summary. */
export async function resumeEngineRun(
  config: EngineSessionClientConfig, runId: string,
): Promise<EngineResumePayload | undefined> {
  if (!isNonEmpty(runId)) return undefined;
  const data = await engineRequest<EngineResumePayload>(config, 'GET', `/api/engine/runs/${encodeURIComponent(runId.trim())}/resume`);
  return data && data.state && data.summary ? { state: data.state, summary: data.summary } : undefined;
}

/** POST /api/engine/repo-map — fetch ranked repository map DSL for a pinned session. */
export async function fetchRepoMap(
  config: EngineSessionClientConfig,
  pin: Pick<EngineSessionPin, 'sessionId' | 'indexSnapshotId'>,
  opts: EngineRepoMapOptions = {},
): Promise<EngineRepoMapResult | undefined> {
  if (!isNonEmpty(pin.sessionId) || !isNonEmpty(pin.indexSnapshotId)) return undefined;
  const body = {
    session_id: pin.sessionId, index_snapshot_id: pin.indexSnapshotId,
    ...(opts.query ? { query: opts.query } : {}),
    ...(opts.tokenBudget !== undefined ? { token_budget: opts.tokenBudget } : {}),
    ...(opts.symbolsPerFile !== undefined ? { symbols_per_file: opts.symbolsPerFile } : {}),
  };
  const data = await engineRequest<EngineRepoMapResult>(config, 'POST', '/api/engine/repo-map', body);
  if (!data || typeof data.map !== 'string') return undefined;
  return {
    map: data.map, tokenCount: Number(data.tokenCount ?? 0),
    fileCount: Number(data.fileCount ?? 0), truncated: Boolean(data.truncated),
  };
}
