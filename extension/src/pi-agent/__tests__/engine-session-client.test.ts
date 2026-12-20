import { describe, it, expect, vi } from 'vitest';
import { createEngineSession, createEngineRun, resumeEngineRun, fetchRepoMap, type EngineSessionClientConfig } from '../engine-session-client';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

const PIN = { sessionId: 'sess-1', repositoryId: 'repo-1', commitId: 'c-1', indexSnapshotId: 'snap-1', runId: 'run-1' };

type EngineCallLog = Array<{ url: string; method?: string; auth?: string; body?: string }>;

/** Appends url/method/auth/body of the request to the call log and returns the URL. */
function recordCall(calls: EngineCallLog, input: RequestInfo | URL, init?: RequestInit): string {
  const headers = (init?.headers ?? {}) as Record<string, string>;
  calls.push({ url: String(input), method: init?.method, auth: headers.Authorization, body: init?.body as string | undefined });
  return String(input);
}

/** Every engine call carries the Bearer token and targets the engine API base path. */
function expectAllCallsForwardAuth(calls: EngineCallLog): void {
  expect(calls).toHaveLength(4);
  for (const c of calls) {
    expect(c.auth).toBe('Bearer jwt-secret-token');
    expect(c.url.startsWith('http://127.0.0.1:48721/api/engine/')).toBe(true);
  }
}

describe('EngineSessionClient (SA4E-411 Wave 2)', () => {
  it('createEngineSession / createEngineRun / resumeEngineRun / fetchRepoMap succeed and forward Bearer token', async () => {
    const calls: Array<{ url: string; method?: string; auth?: string; body?: string }> = [];
    const fetchFn = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = recordCall(calls, input, init);
      if (url.endsWith('/api/engine/sessions')) return jsonResponse({ data: { sessionId: 'sess-1', repositoryId: 'repo-1', commitId: 'c-1', indexSnapshotId: 'snap-1' }, error: null }, 201);
      if (url.endsWith('/api/engine/runs')) return jsonResponse({ data: { runId: 'run-1', sessionId: 'sess-1', status: 'RUNNING' }, error: null }, 201);
      if (url.endsWith('/api/engine/runs/run-1/resume')) return jsonResponse({ data: { state: { run: { id: 'run-1' } }, summary: { runStatus: 'RUNNING' } }, error: null }, 200);
      return jsonResponse({ data: { map: '[REPOSITORY_MAP]\\nsrc/app.ts', tokenCount: 120, fileCount: 1, truncated: false }, error: null }, 200);
    }) as unknown as typeof fetch;
    const cfg: EngineSessionClientConfig = { baseUrl: 'http://127.0.0.1:48721/', getAuthToken: async () => 'jwt-secret-token', fetchFn };
    const pin = await createEngineSession(cfg);
    expect(pin).toEqual({ sessionId: 'sess-1', repositoryId: 'repo-1', commitId: 'c-1', indexSnapshotId: 'snap-1' });
    const run = await createEngineRun(cfg, 'sess-1', { source: 'chat' });
    expect(run).toEqual({ runId: 'run-1', sessionId: 'sess-1', status: 'RUNNING' });
    const resumed = await resumeEngineRun(cfg, 'run-1');
    expect(resumed).toEqual({ state: { run: { id: 'run-1' } }, summary: { runStatus: 'RUNNING' } });
    const repoMap = await fetchRepoMap(cfg, { sessionId: 'sess-1', indexSnapshotId: 'snap-1' }, { query: 'auth', tokenBudget: 1500 });
    expect(repoMap).toEqual({ map: '[REPOSITORY_MAP]\\nsrc/app.ts', tokenCount: 120, fileCount: 1, truncated: false });
    expectAllCallsForwardAuth(calls);
  });

  it('fails open (returns undefined) on 404 NO_READY_SNAPSHOT, 401, and 500 responses', async () => {
    for (const status of [404, 401, 500]) {
      const fetchFn = vi.fn(async () => jsonResponse({ data: null, error: { code: status === 404 ? 'NO_READY_SNAPSHOT' : 'ERR', message: 'fail' } }, status)) as unknown as typeof fetch;
      const cfg: EngineSessionClientConfig = { baseUrl: 'http://127.0.0.1:48721', fetchFn };
      expect(await createEngineSession(cfg)).toBeUndefined();
      expect(await createEngineRun(cfg, 'sess-1')).toBeUndefined();
      expect(await resumeEngineRun(cfg, 'run-1')).toBeUndefined();
      expect(await fetchRepoMap(cfg, { sessionId: 'sess-1', indexSnapshotId: 'snap-1' })).toBeUndefined();
    }
  });

  it('fails open on network error, timeout, and empty baseUrl', async () => {
    const netFail = vi.fn(async () => { throw new Error('ECONNREFUSED'); }) as unknown as typeof fetch;
    expect(await createEngineSession({ baseUrl: 'http://127.0.0.1:48721', fetchFn: netFail })).toBeUndefined();
    const slowFetch = vi.fn((_url: RequestInfo | URL, init?: RequestInit) => new Promise<Response>((_, reject) => { init?.signal?.addEventListener('abort', () => reject(init.signal?.reason ?? new Error('TimeoutError'))); })) as unknown as typeof fetch;
    expect(await createEngineSession({ baseUrl: 'http://127.0.0.1:48721', fetchFn: slowFetch, timeoutMs: 25 })).toBeUndefined();
    expect(await createEngineSession({ baseUrl: '   ', fetchFn: netFail })).toBeUndefined();
  });
});