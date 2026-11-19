/**
 * SA4E-411 Wave 5 (Gap #5) — Unit tests for EngineSseClient (reconnect with
 * Last-Event-ID, 409 SSE_GAP -> resumeEngineRun resync, clean dispose) and
 * executeStagedPatch (APPROVED -> apply, REJECTED -> discard).
 */

import { describe, it, expect, vi } from 'vitest';
import { EngineSseClient, type EngineSseEvent } from '../engine-sse-client.js';
import { executeStagedPatch, type StagedPatchInput } from '../engine-patch-bridge.js';
import type { EngineResumePayload, EngineSessionClientConfig, EngineSessionPin } from '../engine-session-client.js';

function sseStreamResponse(chunks: string[]): Response {
  const encoder = new TextEncoder();
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const c of chunks) controller.enqueue(encoder.encode(c));
      controller.close();
    },
  });
  return new Response(body, { status: 200, headers: { 'Content-Type': 'text/event-stream' } });
}

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

async function waitUntil(pred: () => boolean, timeoutMs = 1500): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (!pred()) {
    if (Date.now() > deadline) throw new Error('waitUntil timeout');
    await new Promise((r) => setTimeout(r, 10));
  }
}

describe('EngineSseClient (SA4E-411 Wave 5)', () => {
  it('delivers 2 frames, reconnects with Last-Event-ID: 2, and receives frame 3 with 0 dup / 0 miss', async () => {
    const received: EngineSseEvent[] = [];
    const seenUrls: string[] = [];
    const seenHeaders: Array<Record<string, string>> = [];
    let call = 0;

    const fetchFn = vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
      call += 1;
      seenUrls.push(String(url));
      seenHeaders.push((init?.headers ?? {}) as Record<string, string>);
      if (call === 1) {
        return sseStreamResponse([
          'id: 1\nevent: RUN_STARTED\ndata: {"step":1}\n\n',
          'id: 2\nevent: APPROVAL_REQUESTED\ndata: {"approvalId":"ap-1"}\n\n',
        ]);
      }
      if (call === 2) {
        // Include a duplicate id:2 to verify deduplication alongside new id:3
        return sseStreamResponse([
          'id: 2\nevent: APPROVAL_REQUESTED\ndata: {"approvalId":"ap-1"}\n\n',
          'id: 3\nevent: PATCH_APPLIED\ndata: {"changeSetId":"cs-1"}\n\n',
        ]);
      }
      return sseStreamResponse([]);
    }) as unknown as typeof fetch;

    const client = new EngineSseClient({
      config: { baseUrl: 'http://127.0.0.1:48721', getAuthToken: async () => 'tok-1', fetchFn },
      runId: 'run-42',
      onEvent: (evt) => received.push(evt),
      reconnectBaseMs: 10,
      reconnectMaxMs: 20,
      maxReconnects: 2,
    });
    client.start();
    await waitUntil(() => received.length === 3);
    client.dispose();

    expect(received.map((e) => [e.id, e.event])).toEqual([
      [1, 'RUN_STARTED'],
      [2, 'APPROVAL_REQUESTED'],
      [3, 'PATCH_APPLIED'],
    ]);
    expect(seenUrls[0]).toBe('http://127.0.0.1:48721/api/engine/runs/run-42/events?follow=1');
    expect(seenHeaders[0].Authorization).toBe('Bearer tok-1');
    expect(seenHeaders[0]['X-SSE-Follow']).toBe('1');
    expect(seenHeaders[0]['Last-Event-ID']).toBeUndefined();
    expect(seenHeaders[1]['X-SSE-Follow']).toBe('1');
    expect(seenHeaders[1]['Last-Event-ID']).toBe('2');
    expect(client.getLastEventId()).toBe(3);
  });

  it('calls resumeEngineRun() automatically on HTTP 409 SSE_GAP and invokes onResync', async () => {
    const resyncs: EngineResumePayload[] = [];
    const urls: string[] = [];
    const fetchFn = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      urls.push(url);
      if (url.includes('/events')) return jsonResponse(409, { data: null, error: { code: 'SSE_GAP' } });
      return jsonResponse(200, {
        data: { state: { events: [{ run_seq: 5 }, { run_seq: 7 }] }, summary: { runStatus: 'RUNNING' } },
        error: null,
      });
    }) as unknown as typeof fetch;

    const client = new EngineSseClient({
      config: { baseUrl: 'http://127.0.0.1:48721', fetchFn },
      runId: 'run-gap',
      initialLastEventId: 1,
      onEvent: () => { /* none */ },
      onResync: (p) => { resyncs.push(p); client.dispose(); },
      reconnectBaseMs: 10,
      maxReconnects: 1,
    });
    client.start();
    await waitUntil(() => resyncs.length === 1);

    expect(urls).toEqual([
      'http://127.0.0.1:48721/api/engine/runs/run-gap/events?follow=1',
      'http://127.0.0.1:48721/api/engine/runs/run-gap/resume',
    ]);
    expect(client.getLastEventId()).toBe(7);
  });

  it('dispose() aborts active fetch and prevents further reconnects', async () => {
    let aborted = false;
    const fetchMock = vi.fn((_url: RequestInfo | URL, init?: RequestInit) => new Promise<Response>((_, reject) => {
      init?.signal?.addEventListener('abort', () => { aborted = true; reject(new Error('aborted')); });
    }));

    const client = new EngineSseClient({
      config: { baseUrl: 'http://127.0.0.1:48721', fetchFn: fetchMock as unknown as typeof fetch },
      runId: 'run-abort',
      onEvent: () => { /* none */ },
      reconnectBaseMs: 10,
    });
    client.start();
    await waitUntil(() => fetchMock.mock.calls.length === 1);
    client.dispose();
    await new Promise((r) => setTimeout(r, 40));

    expect(aborted).toBe(true);
    expect(client.isDisposed()).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

describe('executeStagedPatch (SA4E-411 Wave 5)', () => {
  const pin: EngineSessionPin = {
    sessionId: 'sess-1', repositoryId: 'repo-1', commitId: 'c-1', indexSnapshotId: 'snap-1', runId: 'run-1',
  };
  const patchInput: StagedPatchInput = {
    filePath: 'src/app.ts', originalContentHash: 'aaa', diff: '@@ -1 +1 @@\n-a\n+b', expectedNewHash: 'bbb',
  };

  it('APPROVED path: stage -> decide(APPROVED) -> apply', async () => {
    const calls: Array<{ url: string; body: Record<string, unknown> }> = [];
    const fetchFn = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      calls.push({ url, body: JSON.parse(String(init?.body ?? '{}')) });
      if (url.endsWith('/patches/stage')) return jsonResponse(201, { data: { changeSetId: 'cs-1', approvalId: 'ap-1', status: 'OPEN' } });
      if (url.endsWith('/decision')) return jsonResponse(200, { data: { approvalId: 'ap-1', decision: 'APPROVED' } });
      if (url.endsWith('/apply')) return jsonResponse(200, { data: { changeSetId: 'cs-1', status: 'APPLIED', newHash: 'bbb' } });
      return jsonResponse(404, { data: null, error: { code: 'NOT_FOUND' } });
    }) as unknown as typeof fetch;

    const cfg: EngineSessionClientConfig = { baseUrl: 'http://127.0.0.1:48721', getAuthToken: () => 'jwt-x', fetchFn };
    const result = await executeStagedPatch(cfg, pin, patchInput, async () => 'APPROVED' as const);

    expect(result).toEqual({ ok: true, status: 'APPLIED', changeSetId: 'cs-1', approvalId: 'ap-1', newHash: 'bbb' });
    expect(calls.map((c) => c.url)).toEqual([
      'http://127.0.0.1:48721/api/engine/runs/run-1/patches/stage',
      'http://127.0.0.1:48721/api/engine/approvals/ap-1/decision',
      'http://127.0.0.1:48721/api/engine/runs/run-1/patches/cs-1/apply',
    ]);
    expect(calls[1].body).toMatchObject({ run_id: 'run-1', decision: 'APPROVED' });
    expect(calls[2].body).toEqual({ approval_id: 'ap-1' });
  });

  it('REJECTED path: stage -> decide(REJECTED) -> discard', async () => {
    const calls: Array<{ url: string; body: Record<string, unknown> }> = [];
    const fetchFn = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      calls.push({ url, body: JSON.parse(String(init?.body ?? '{}')) });
      if (url.endsWith('/patches/stage')) return jsonResponse(201, { data: { changeSetId: 'cs-2', approvalId: 'ap-2', status: 'OPEN' } });
      if (url.endsWith('/decision')) return jsonResponse(200, { data: { approvalId: 'ap-2', decision: 'REJECTED' } });
      if (url.endsWith('/discard')) return jsonResponse(200, { data: { changeSetId: 'cs-2', status: 'DISCARDED' } });
      return jsonResponse(404, { data: null, error: { code: 'NOT_FOUND' } });
    }) as unknown as typeof fetch;

    const cfg: EngineSessionClientConfig = { baseUrl: 'http://127.0.0.1:48721', fetchFn };
    const result = await executeStagedPatch(cfg, pin, patchInput, async () => ({
      decision: 'REJECTED', decidedBy: 'reviewer', reason: 'needs refactor',
    }));

    expect(result).toEqual({ ok: true, status: 'DISCARDED', changeSetId: 'cs-2', approvalId: 'ap-2' });
    expect(calls.map((c) => c.url)).toEqual([
      'http://127.0.0.1:48721/api/engine/runs/run-1/patches/stage',
      'http://127.0.0.1:48721/api/engine/approvals/ap-2/decision',
      'http://127.0.0.1:48721/api/engine/runs/run-1/patches/cs-2/discard',
    ]);
    expect(calls[1].body).toEqual({ run_id: 'run-1', decision: 'REJECTED', decided_by: 'reviewer' });
    expect(calls[2].body).toEqual({ reason: 'needs refactor' });
  });
});
