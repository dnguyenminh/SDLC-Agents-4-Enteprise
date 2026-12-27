/**
 * Fetches live MCP tool catalog & policy metadata from backend `GET /mcp/tools/list` (SA4E-483).
 * Uses a strict 5,000 ms timeout, forwards active auth headers, and caches server policies
 * so runtime approval checks can enforce `requireApproval: 'always'` (SEC-483-03).
 */
import * as vscode from 'vscode';

export interface RemoteToolPolicy {
  visibility: 'visible' | 'hidden';
  outputMasking: 'none' | 'pii-secrets' | 'strict';
  requireApproval: 'default' | 'always';
}

export interface RemoteToolEntry {
  name: string;
  description?: string;
  serverId?: string;
  parameters?: unknown;
  _policy?: RemoteToolPolicy;
}

export interface CatalogFetchResult {
  tools: RemoteToolEntry[];
  syncStatus: 'synced' | 'offline';
  syncedAt?: string;
  error?: string;
}

export interface CatalogFetchOptions {
  baseUrl?: string;
  authHeaders?: Record<string, string>;
  getAuthHeaders?: () => Record<string, string>;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
}

export const CATALOG_FETCH_TIMEOUT_MS = 5_000;

/** SEC-483-03: latest backend policy map keyed by canonical tool name. */
const cachedPolicyByTool = new Map<string, RemoteToolPolicy>();

/** Read the last-synced backend policy for a tool (or approval key like `tool:<name>`). */
export function getCachedToolPolicy(keyOrName: string): RemoteToolPolicy | undefined {
  const name = keyOrName.startsWith('tool:') ? keyOrName.slice(5) : keyOrName;
  return cachedPolicyByTool.get(name);
}

/** Test/reset helper for cached backend tool policies. */
export function clearCachedToolPolicies(): void {
  cachedPolicyByTool.clear();
}

function resolveBackendConfig(opts?: CatalogFetchOptions): { baseUrl: string; authHeaders: Record<string, string> } {
  const cfg = vscode.workspace.getConfiguration('sdlcAgents');
  const rawUrl = opts?.baseUrl
    || cfg.get<string>('backendUrl')
    || cfg.get<string>('codeIntelUrl')
    || cfg.get<string>('serverUrl')
    || 'http://127.0.0.1:48721';
  const baseUrl = rawUrl.replace(/\/+$/, '');
  const dynamicHeaders = opts?.getAuthHeaders ? opts.getAuthHeaders() : {};
  const apiKey = cfg.get<string>('apiKey') || process.env.CODE_INTEL_API_KEY || '';
  const authHeaders: Record<string, string> = {
    ...(apiKey ? { 'X-API-Key': apiKey } : {}),
    ...dynamicHeaders,
    ...(opts?.authHeaders ?? {}),
  };
  return { baseUrl, authHeaders };
}

function normalizeRemoteTool(raw: unknown): RemoteToolEntry | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const name = typeof obj.name === 'string' ? obj.name : '';
  if (!name) return null;
  const policyObj = (obj._policy ?? obj.policy) as Record<string, unknown> | undefined;
  const _policy: RemoteToolPolicy | undefined = policyObj
    ? {
        visibility: policyObj.visibility === 'hidden' ? 'hidden' : 'visible',
        outputMasking:
          policyObj.outputMasking === 'strict' || policyObj.outputMasking === 'pii-secrets'
            ? policyObj.outputMasking
            : 'none',
        requireApproval: policyObj.requireApproval === 'always' ? 'always' : 'default',
      }
    : undefined;
  return {
    name,
    description: typeof obj.description === 'string' ? obj.description : undefined,
    serverId: typeof obj.serverId === 'string' ? obj.serverId : undefined,
    parameters: obj.inputSchema ?? obj.parameters,
    _policy,
  };
}

export function unwrapToolListPayload(payload: unknown): RemoteToolEntry[] {
  const list = Array.isArray(payload)
    ? payload
    : payload && typeof payload === 'object' && Array.isArray((payload as { tools?: unknown[] }).tools)
      ? (payload as { tools: unknown[] }).tools
      : [];
  const out: RemoteToolEntry[] = [];
  for (const item of list) {
    const normalized = normalizeRemoteTool(item);
    if (normalized) out.push(normalized);
  }
  return out;
}

export async function fetchRemoteToolCatalog(opts?: CatalogFetchOptions): Promise<CatalogFetchResult> {
  const resolved = resolveBackendConfig(opts);
  const timeoutMs = opts?.timeoutMs ?? CATALOG_FETCH_TIMEOUT_MS;
  const fetchFn = opts?.fetchImpl ?? fetch;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetchFn(`${resolved.baseUrl}/mcp/tools/list?includeHidden=true`, {
      method: 'GET',
      headers: { Accept: 'application/json', ...resolved.authHeaders },
      signal: controller.signal,
    });
    if (!res.ok) {
      return { tools: [], syncStatus: 'offline', error: `HTTP ${res.status} (${resolved.baseUrl})` };
    }
    const tools = unwrapToolListPayload(await res.json());
    cachedPolicyByTool.clear();
    for (const t of tools) {
      if (t._policy) cachedPolicyByTool.set(t.name, t._policy);
    }
    return { tools, syncStatus: 'synced', syncedAt: new Date().toISOString() };
  } catch (err) {
    const msg = err instanceof Error && err.name === 'AbortError'
      ? `Request timed out (5s) at ${resolved.baseUrl}`
      : `${String((err as Error)?.message || err)} (${resolved.baseUrl})`;
    return { tools: [], syncStatus: 'offline', error: msg };
  } finally {
    clearTimeout(timer);
  }
}
