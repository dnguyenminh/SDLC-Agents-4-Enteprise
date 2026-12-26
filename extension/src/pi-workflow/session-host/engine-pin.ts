/**
 * SA4E-411 Wave 2 (Gap #2) — SessionHost helper that pins a chat session +
 * starts a durable agent_run on the backend (strict fail-open).
 */

import {
  createEngineRun,
  createEngineSession,
  type EngineSessionClientConfig,
  type EngineSessionPin,
} from '../../pi-agent/engine-session-client.js';
import { localBaseUrlOf } from '../../config/harness-constants.js';

/** Build an EngineSessionClientConfig from explicit config or local server port. */
export function buildEngineSessionConfig(
  serverManager?: { port?: number | null },
  explicit?: EngineSessionClientConfig,
  getAuthToken?: EngineSessionClientConfig['getAuthToken'],
  getProjectId?: EngineSessionClientConfig['getProjectId'],
): EngineSessionClientConfig | undefined {
  if (explicit?.baseUrl?.trim()) {
    const needsAuth = !explicit.getAuthToken && Boolean(getAuthToken);
    const needsProject = !explicit.projectId && !explicit.getProjectId && Boolean(getProjectId);
    if (!needsAuth && !needsProject) return explicit;
    return {
      ...explicit,
      ...(needsAuth ? { getAuthToken } : {}),
      ...(needsProject ? { getProjectId } : {}),
    };
  }
  const port = serverManager?.port;
  if (typeof port === 'number' && Number.isInteger(port) && port > 0) {
    return {
      baseUrl: localBaseUrlOf(port),
      ...(getAuthToken ? { getAuthToken } : {}),
      ...(getProjectId ? { getProjectId } : {}),
    };
  }
  return undefined;
}

/**
 * Resolve a pinned engine session + agent run for a newly created SessionHost.
 * Returns undefined whenever config.baseUrl is missing or the backend is offline/unindexed.
 */
export async function resolveEnginePinForHost(
  config?: EngineSessionClientConfig,
): Promise<EngineSessionPin | undefined> {
  if (!config?.baseUrl?.trim()) return undefined;
  try {
    const session = await createEngineSession(config);
    if (!session) return undefined;
    const run = await createEngineRun(config, session.sessionId);
    return run?.runId ? { ...session, runId: run.runId } : session;
  } catch {
    return undefined;
  }
}
