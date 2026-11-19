/**
 * SA4E-411 Wave 2 (Gap #2) — Unit tests for EngineSessionClient & SessionHost
 * engine-pin helper (happy paths, Authorization header, strict fail-open).
 */

import { describe, it, expect, vi } from 'vitest';
import {
  createEngineSession,
  createEngineRun,
  resumeEngineRun,
  fetchRepoMap,
  type EngineSessionClientConfig,
} from '../engine-session-client.js';
import {
  buildEngineSessionConfig,
  resolveEnginePinForHost,
} from '../../pi-workflow/session-host/engine-pin.js';

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('EngineSessionClient (SA4E-411 Wave 2)', () => {
  it('createEngineSession / createEngineRun / resumeEngineRun / fetchRepoMap succeed and forward Bearer token', async () => {
    const calls: Array<{ url: string; method?: string; auth?: string; body?: string }> = [];
    const fetchFn = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const headers = (init?.headers ?? {}) as Record<string, string>;
      calls.push({ url, method: init?.method, auth: headers.Authorization, body: init?.body as string | undefined });
      if (url.endsWith('/api/engine/sessions')) {
        return jsonResponse(201, {
          data: { sessionId: 'sess-1', repositoryId: 'repo-1', commitId: 'c-1', indexSnapshotId: 'snap-1' },
          error: null,
        });
      }
      if (url.endsWith('/api/engine/runs')) {
        return jsonResponse(201, { data: { runId: 'run-1', sessionId: 'sess-1', status: 'RUNNING' }, error: null });
      }
      if (url.endsWith('/api/engine/runs/run-1/resume')) {
        return jsonResponse(200, { data: { state: { run: { id: 'run-1' } }, summary: { runStatus: 'RUNNING' } }, error: null });
      }
      return jsonResponse(200, {
        data: { map: '[REPOSITORY_MAP]\nsrc/app.ts', tokenCount: 120, fileCount: 1, truncated: false },
        error: null,
      });
    }) as unknown as typeof fetch;

    const cfg: EngineSessionClientConfig = {
      baseUrl: 'http://127.0.0.1:48721/',
      getAuthToken: async () => 'jwt-secret-token',
      fetchFn,
    };

    const pin = await createEngineSession(cfg);
    expect(pin).toEqual({ sessionId: 'sess-1', repositoryId: 'repo-1', commitId: 'c-1', indexSnapshotId: 'snap-1' });

    const run = await createEngineRun(cfg, 'sess-1', { source: 'chat' });
    expect(run).toEqual({ runId: 'run-1', sessionId: 'sess-1', status: 'RUNNING' });

    const resumed = await resumeEngineRun(cfg, 'run-1');
    expect(resumed).toEqual({ state: { run: { id: 'run-1' } }, summary: { runStatus: 'RUNNING' } });

    const repoMap = await fetchRepoMap(cfg, { sessionId: 'sess-1', indexSnapshotId: 'snap-1' }, { query: 'auth', tokenBudget: 1500 });
    expect(repoMap).toEqual({ map: '[REPOSITORY_MAP]\nsrc/app.ts', tokenCount: 120, fileCount: 1, truncated: false });

    expect(calls).toHaveLength(4);
    for (const c of calls) {
      expect(c.auth).toBe('Bearer jwt-secret-token');
      expect(c.url.startsWith('http://127.0.0.1:48721/api/engine/')).toBe(true);
    }
  });

  it('fails open (returns undefined) on 404 NO_READY_SNAPSHOT, 401, and 500 responses', async () => {
    for (const status of [404, 401, 500]) {
      const fetchFn = vi.fn(async () => jsonResponse(status, {
        data: null,
        error: { code: status === 404 ? 'NO_READY_SNAPSHOT' : 'ERR', message: 'fail' },
      })) as unknown as typeof fetch;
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

    const slowFetch = vi.fn((_url: RequestInfo | URL, init?: RequestInit) => new Promise<Response>((_, reject) => {
      init?.signal?.addEventListener('abort', () => reject(init.signal?.reason ?? new Error('TimeoutError')));
    })) as unknown as typeof fetch;
    expect(await createEngineSession({ baseUrl: 'http://127.0.0.1:48721', fetchFn: slowFetch, timeoutMs: 25 })).toBeUndefined();

    expect(await createEngineSession({ baseUrl: '   ', fetchFn: netFail })).toBeUndefined();
  });

  it('resolveEnginePinForHost pins session + run and fails open when config is missing or backend rejects', async () => {
    expect(await resolveEnginePinForHost(undefined)).toBeUndefined();
    expect(await resolveEnginePinForHost({ baseUrl: '' })).toBeUndefined();
    expect(buildEngineSessionConfig(undefined)).toBeUndefined();
    expect(buildEngineSessionConfig({ port: 48721 })).toEqual({ baseUrl: 'http://127.0.0.1:48721' });

    const okFetch = vi.fn(async (input: RequestInfo | URL) => {
      if (String(input).endsWith('/sessions')) {
        return jsonResponse(201, {
          data: { sessionId: 's-9', repositoryId: 'r-9', commitId: 'c-9', indexSnapshotId: 'snap-9' }, error: null,
        });
      }
      return jsonResponse(201, { data: { runId: 'run-9', sessionId: 's-9', status: 'RUNNING' }, error: null });
    }) as unknown as typeof fetch;
    expect(await resolveEnginePinForHost({ baseUrl: 'http://127.0.0.1:48721', fetchFn: okFetch })).toEqual({
      sessionId: 's-9', repositoryId: 'r-9', commitId: 'c-9', indexSnapshotId: 'snap-9', runId: 'run-9',
    });

    const partialFetch = vi.fn(async (input: RequestInfo | URL) => {
      if (String(input).endsWith('/sessions')) {
        return jsonResponse(201, {
          data: { sessionId: 's-10', repositoryId: 'r-10', commitId: 'c-10', indexSnapshotId: 'snap-10' }, error: null,
        });
      }
      return jsonResponse(500, { data: null, error: { code: 'INTERNAL_ERROR', message: 'boom' } });
    }) as unknown as typeof fetch;
    expect(await resolveEnginePinForHost({ baseUrl: 'http://127.0.0.1:48721', fetchFn: partialFetch })).toEqual({
      sessionId: 's-10', repositoryId: 'r-10', commitId: 'c-10', indexSnapshotId: 'snap-10',
    });

    const downFetch = vi.fn(async () => jsonResponse(404, { data: null, error: { code: 'NO_READY_SNAPSHOT' } })) as unknown as typeof fetch;
    expect(await resolveEnginePinForHost({ baseUrl: 'http://127.0.0.1:48721', fetchFn: downFetch })).toBeUndefined();
  });
});
