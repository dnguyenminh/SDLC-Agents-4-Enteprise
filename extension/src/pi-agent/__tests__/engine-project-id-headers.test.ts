/**
 * DEFECT-CHAT16K-01 — Unit tests verifying X-Project-Id header propagation
 * across all 4 Engine v6 HTTP clients and workspace/chat composition roots.
 */

import { describe, it, expect, vi, afterEach } from 'vitest';
import {
  buildEngineAuthHeaders,
  createEngineSession,
  createEngineRun,
  resumeEngineRun,
  fetchRepoMap,
  type EngineSessionClientConfig,
  type EngineSessionPin,
} from '../engine-session-client.js';
import {
  saveEnginePlan,
  addEngineStep,
  updateEngineStep,
  finishEngineRun,
  execEngineSandbox,
} from '../engine-run-client.js';
import { EngineSseClient } from '../engine-sse-client.js';
import { executeStagedPatch } from '../engine-patch-bridge.js';
import { buildEngineSessionConfig } from '../../pi-workflow/session-host/engine-pin.js';
import { resolveChatEngineSessionConfig } from '../../chat-panel/chat-panel-provider/engine-factory.js';
import { setProjectId, getProjectId } from '../../extension/registration/project-id.js';
import { createWorkspaceEngineSessionConfig } from '../../extension/registration/workspace-init.js';

const jsonRes = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

const PIN: EngineSessionPin = {
  sessionId: 'sess-1',
  repositoryId: 'repo-1',
  commitId: 'c-1',
  indexSnapshotId: 'snap-1',
  runId: 'run-1',
};

describe('DEFECT-CHAT16K-01 — Engine v6 X-Project-Id headers', () => {
  const originalPid = getProjectId();
  afterEach(() => { setProjectId(originalPid); });

  it('buildEngineAuthHeaders prefers getProjectId() over static projectId and fails open', async () => {
    const dynamic = await buildEngineAuthHeaders({
      baseUrl: 'http://127.0.0.1:48721',
      getAuthToken: () => 'jwt-1',
      projectId: 'static-pid',
      getProjectId: async () => 'dynamic-pid',
    }, true);
    expect(dynamic).toEqual({
      'Content-Type': 'application/json',
      Authorization: 'Bearer jwt-1',
      'X-Project-Id': 'dynamic-pid',
    });

    const fallback = await buildEngineAuthHeaders({
      baseUrl: 'http://127.0.0.1:48721',
      projectId: 'static-pid',
      getProjectId: () => { throw new Error('boom'); },
    }, false);
    expect(fallback).toEqual({ 'X-Project-Id': 'static-pid' });

    const empty = await buildEngineAuthHeaders({ baseUrl: 'http://127.0.0.1:48721', projectId: '   ' }, false);
    expect(empty['X-Project-Id']).toBeUndefined();
  });

  it('engine-session-client sends X-Project-Id on sessions, runs, resume, and repo-map', async () => {
    const seenProjectIds: Array<string | undefined> = [];
    const fetchFn = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const headers = (init?.headers ?? {}) as Record<string, string>;
      seenProjectIds.push(headers['X-Project-Id']);
      const url = String(input);
      if (url.endsWith('/sessions')) return jsonRes(201, { data: PIN });
      if (url.endsWith('/runs')) return jsonRes(201, { data: { runId: 'run-1', sessionId: 'sess-1', status: 'RUNNING' } });
      if (url.endsWith('/resume')) return jsonRes(200, { data: { state: {}, summary: {} } });
      return jsonRes(200, { data: { map: 'm', tokenCount: 1, fileCount: 1, truncated: false } });
    }) as unknown as typeof fetch;

    const cfg: EngineSessionClientConfig = { baseUrl: 'http://127.0.0.1:48721', getProjectId: () => 'proj-abc', fetchFn };
    expect(await createEngineSession(cfg)).toBeDefined();
    expect(await createEngineRun(cfg, 'sess-1')).toBeDefined();
    expect(await resumeEngineRun(cfg, 'run-1')).toBeDefined();
    expect(await fetchRepoMap(cfg, PIN)).toBeDefined();
    expect(seenProjectIds).toEqual(['proj-abc', 'proj-abc', 'proj-abc', 'proj-abc']);
  });

  it('engine-run-client sends X-Project-Id on plan, step, update, finish, and sandbox exec', async () => {
    const seenProjectIds: Array<string | undefined> = [];
    const fetchFn = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const headers = (init?.headers ?? {}) as Record<string, string>;
      seenProjectIds.push(headers['X-Project-Id']);
      const url = String(input);
      if (url.endsWith('/plans')) return jsonRes(201, { data: { planId: 'p-1', runId: 'run-1', version: 1, status: 'ACTIVE' } });
      if (url.endsWith('/steps')) return jsonRes(201, { data: { stepId: 'st-1', runId: 'run-1', stepIndex: 0, status: 'RUNNING' } });
      if (url.includes('/steps/')) return jsonRes(200, { data: { stepId: 'st-1', runId: 'run-1', status: 'DONE' } });
      if (url.endsWith('/finish')) return jsonRes(200, { data: { runId: 'run-1', status: 'COMPLETED' } });
      return jsonRes(200, { data: { exitCode: 0, stdout: 'ok', stderr: '' } });
    }) as unknown as typeof fetch;

    const cfg: EngineSessionClientConfig = { baseUrl: 'http://127.0.0.1:48721', projectId: 'proj-run', fetchFn };
    expect(await saveEnginePlan(cfg, 'run-1', { objective: 'fix' })).toBeDefined();
    expect(await addEngineStep(cfg, 'run-1', { title: 'step 1' })).toBeDefined();
    expect(await updateEngineStep(cfg, 'run-1', 'st-1', { status: 'DONE' })).toBeDefined();
    expect(await finishEngineRun(cfg, 'run-1', { status: 'COMPLETED' })).toBeDefined();
    expect((await execEngineSandbox(cfg, { executable: 'node', args: ['-v'] })).ok).toBe(true);
    expect(seenProjectIds).toEqual(['proj-run', 'proj-run', 'proj-run', 'proj-run', 'proj-run']);
  });

  it('engine-sse-client and engine-patch-bridge send X-Project-Id on all requests', async () => {
    const sseHeaders: Array<Record<string, string>> = [];
    const sseFetch = vi.fn(async (_u: RequestInfo | URL, init?: RequestInit) => {
      sseHeaders.push((init?.headers ?? {}) as Record<string, string>);
      return new Response('id: 1\nevent: RUN_STARTED\ndata: {}\n\n', {
        status: 200, headers: { 'Content-Type': 'text/event-stream' },
      });
    }) as unknown as typeof fetch;

    await new Promise<void>((resolve) => {
      const client = new EngineSseClient({
        config: { baseUrl: 'http://127.0.0.1:48721', getProjectId: () => 'proj-sse', fetchFn: sseFetch },
        runId: 'run-1',
        onEvent: () => { client.dispose(); resolve(); },
        maxReconnects: 0,
      });
      client.start();
    });
    expect(sseHeaders[0]['X-Project-Id']).toBe('proj-sse');

    const patchProjectIds: Array<string | undefined> = [];
    const patchFetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      patchProjectIds.push(((init?.headers ?? {}) as Record<string, string>)['X-Project-Id']);
      const url = String(input);
      if (url.endsWith('/stage')) return jsonRes(201, { data: { changeSetId: 'cs-1', approvalId: 'ap-1', status: 'OPEN' } });
      if (url.endsWith('/decision')) return jsonRes(200, { data: { approvalId: 'ap-1', decision: 'APPROVED' } });
      return jsonRes(200, { data: { changeSetId: 'cs-1', status: 'APPLIED', newHash: 'h2' } });
    }) as unknown as typeof fetch;

    const patchRes = await executeStagedPatch(
      { baseUrl: 'http://127.0.0.1:48721', projectId: 'proj-patch', fetchFn: patchFetch },
      PIN,
      { filePath: 'a.ts', originalContentHash: 'h1', diff: '@@', expectedNewHash: 'h2' },
      async () => 'APPROVED',
    );
    expect(patchRes.ok).toBe(true);
    expect(patchProjectIds).toEqual(['proj-patch', 'proj-patch', 'proj-patch']);
  });

  it('wires getProjectId in createWorkspaceEngineSessionConfig, buildEngineSessionConfig, and resolveChatEngineSessionConfig', async () => {
    setProjectId('ws-proj-99');
    const wsCfg = createWorkspaceEngineSessionConfig('http://127.0.0.1:48721');
    expect(wsCfg.getProjectId()).toBe('ws-proj-99');

    const preserved = buildEngineSessionConfig(undefined, { baseUrl: 'http://x', projectId: 'explicit-pid' }, undefined, () => 'fallback');
    expect(preserved?.projectId).toBe('explicit-pid');
    expect(preserved?.getProjectId).toBeUndefined();

    const enriched = resolveChatEngineSessionConfig({ port: 48721 } as never, { baseUrl: 'http://x', getAuthToken: () => 'tok' });
    expect(await enriched?.getProjectId?.()).toBe('ws-proj-99');

    const fromPort = resolveChatEngineSessionConfig({ port: 48721 } as never);
    expect(await fromPort?.getProjectId?.()).toBe('ws-proj-99');
  });
});
