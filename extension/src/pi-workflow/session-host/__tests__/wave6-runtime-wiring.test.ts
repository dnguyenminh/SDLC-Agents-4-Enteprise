/** SA4E-411 Wave 6A/6C — End-to-end Extension Wiring tests (eviction, staged patch, sandbox_exec, lifecycle). */
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { createHash } from 'node:crypto';
import { describe, it, expect, vi, afterEach } from 'vitest';
import type { Message } from '@earendil-works/pi-ai';
import { createSessionEvictionExtension } from '../session-eviction-hook.js';
import { buildSandboxExecTool, SANDBOX_EXEC_TOOL_NAME, wrapWriteToolsWithStagedPatch } from '../engine-safe-tools.js';
import { buildSessionLoadout, getSessionToolLoadout } from '../loadout.js';
import { EngineRunLifecycleTracker } from '../../pi-workflow-adapter/engine-lifecycle.js';
import { PiWorkflowAdapter } from '../../pi-workflow-adapter.js';
import { ToolApprovalGate } from '../../../chat/engine/ToolApprovalGate.js';
import type { EngineSessionClientConfig, EngineSessionPin } from '../../../pi-agent/engine-session-client.js';
import type { ChatExtToWebviewMessage } from '../../../chat-panel/message-protocol.js';

const PIN: EngineSessionPin = { sessionId: 'sess-w6', repositoryId: 'repo-w6', commitId: 'c-w6', indexSnapshotId: 'snap-w6', runId: 'run-w6' };
const sha = (s: string) => createHash('sha256').update(s, 'utf8').digest('hex');
const jsonRes = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const wireText = (tokens: number, prefix = '') => prefix + 'x'.repeat(Math.max(0, tokens * 3 - prefix.length));
const VALID_SP = '<scratchpad>\n* Goal: fix\n* DeadEnds: none\n* Facts: keep [evidence:ev-1]\n* Plan: read\n</scratchpad>';
const tmpDirs: string[] = [];
afterEach(async () => { for (const dir of tmpDirs.splice(0)) await fs.rm(dir, { recursive: true, force: true }); });

describe('Wave 6A — Mảnh 1: Primary AgentSession context eviction hook (SA4E-421)', () => {
  it('evicts stale tool results >75% historyBudget, protects referenced evidence & inUse, keeps tombstone', () => {
    const ext = createSessionEvictionExtension(1000);
    let contextHandler: ((ev: { type: 'context'; messages: Message[] }) => { messages: Message[] } | undefined) | undefined;
    const factory = typeof ext === 'function' ? ext : ext.factory;
    factory({
      on: (name: string, fn: unknown) => { if (name === 'context') contextHandler = fn as typeof contextHandler; },
    } as never);
    expect(contextHandler).toBeDefined();

    const messages: Message[] = [
      { role: 'user', content: 'fix bug', timestamp: 0 } as Message,
      { role: 'assistant', content: [{ type: 'toolCall', id: 'tc-stale', name: 'search_symbols', arguments: {} }], timestamp: 0 } as Message,
      { role: 'toolResult', toolCallId: 'tc-stale', toolName: 'search_symbols', content: [{ type: 'text', text: wireText(450) }], isError: false, timestamp: 0 } as Message,
      { role: 'assistant', content: [{ type: 'toolCall', id: 'tc-ev', name: 'search_symbols', arguments: {} }], timestamp: 0 } as Message,
      { role: 'toolResult', toolCallId: 'tc-ev', toolName: 'search_symbols', content: [{ type: 'text', text: wireText(180, '[evidence:ev-1] ') }], isError: false, timestamp: 0 } as Message,
      { role: 'assistant', content: [{ type: 'text', text: VALID_SP }, { type: 'toolCall', id: 'tc-read', name: 'read_code_block', arguments: {} }], timestamp: 0 } as Message,
      { role: 'toolResult', toolCallId: 'tc-read', toolName: 'read_code_block', content: [{ type: 'text', text: wireText(180, 'fn() {} ') }], isError: false, timestamp: 0 } as Message,
    ];
    const out = contextHandler!({ type: 'context', messages });
    expect(out?.messages).toBeDefined();
    const byId = (id: string) => out!.messages.find((m) => (m as { toolCallId?: string }).toolCallId === id) as { content: Array<{ text: string }> };
    expect(byId('tc-stale').content[0].text).toBe('[evicted tool_call_id=tc-stale]');
    expect(byId('tc-ev').content[0].text).toContain('evidence:ev-1');
    expect(byId('tc-read').content[0].text).toContain('fn() {}');
  });
});

describe('Wave 6A — Mảnh 2: Staged Patch edit/write & sandbox_exec (SA4E-417, SA4E-424)', () => {
  it('routes edit/write via executeStagedPatch when enginePin is active, falls back locally when unpinned', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'w6-patch-'));
    tmpDirs.push(dir);
    await fs.writeFile(path.join(dir, 'app.ts'), 'const v = 1;\n', 'utf8');

    const calls: Array<{ url: string; body: Record<string, unknown> }> = [];
    const fetchFn = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      calls.push({ url, body: JSON.parse(String(init?.body ?? '{}')) });
      if (url.endsWith('/patches/stage')) return jsonRes(201, { data: { changeSetId: 'cs-1', approvalId: 'ap-1', status: 'OPEN' } });
      if (url.endsWith('/decision')) return jsonRes(200, { data: { approvalId: 'ap-1', decision: 'APPROVED' } });
      if (url.endsWith('/apply')) return jsonRes(200, { data: { changeSetId: 'cs-1', status: 'APPLIED', newHash: sha('const v = 2;\n') } });
      if (url.endsWith('/discard')) return jsonRes(200, { data: { changeSetId: 'cs-1', status: 'DISCARDED' } });
      return jsonRes(404, { data: null, error: { code: 'NOT_FOUND' } });
    }) as unknown as typeof fetch;

    const fallbackEdit = vi.fn(async () => ({ content: [{ type: 'text' as const, text: 'local-edit' }], details: {} }));
    const fallbackWrite = vi.fn(async () => ({ content: [{ type: 'text' as const, text: 'local-write' }], details: {} }));
    const baseEdit = { name: 'edit', label: 'edit', description: '', parameters: {} as never, execute: fallbackEdit };
    const baseWrite = { name: 'write', label: 'write', description: '', parameters: {} as never, execute: fallbackWrite };
    let activePin: EngineSessionPin | undefined = PIN;
    const cfg: EngineSessionClientConfig = { baseUrl: 'http://127.0.0.1:48721', getAuthToken: () => 'jwt', fetchFn };

    const [editTool, writeTool] = wrapWriteToolsWithStagedPatch(undefined, {
      workspaceRoot: dir, engineSessionConfig: cfg, getEnginePin: () => activePin,
      patchApprovalGate: async () => 'APPROVED' as const, baseEditTool: baseEdit, baseWriteTool: baseWrite,
    });

    const editRes = await editTool.execute('tc-1', { path: 'app.ts', edits: [{ oldText: 'const v = 1;', newText: 'const v = 2;' }] }, undefined, undefined, undefined as never);
    expect(editRes.details).toMatchObject({ ok: true, status: 'APPLIED', changeSetId: 'cs-1' });
    expect(calls[0].body).toMatchObject({ file_path: 'app.ts', original_content_hash: sha('const v = 1;\n'), expected_new_hash: sha('const v = 2;\n') });
    expect(fallbackEdit).not.toHaveBeenCalled();

    // Fail-closed default gate when no patchApprovalGate is supplied -> REJECTED -> discard
    const [defaultWrite] = wrapWriteToolsWithStagedPatch(undefined, {
      workspaceRoot: dir, engineSessionConfig: cfg, getEnginePin: () => activePin, baseWriteTool: baseWrite,
    });
    const rej = await defaultWrite.execute('tc-rej', { path: 'app.ts', content: 'const v = 3;\n' }, undefined, undefined, undefined as never);
    expect(rej.details).toMatchObject({ ok: true, status: 'DISCARDED', isError: true });

    // Unpinned/offline fallback -> delegates verbatim to local write tool
    activePin = undefined;
    const localRes = await writeTool.execute('tc-2', { path: 'new.ts', content: 'hi' }, undefined, undefined, undefined as never);
    expect(fallbackWrite).toHaveBeenCalledTimes(1);
    expect(localRes.content[0]).toEqual({ type: 'text', text: 'local-write' });
  });

  it('sandbox_exec posts /api/engine/sandbox/exec with run_id and fails closed on HTTP 403', async () => {
    expect(getSessionToolLoadout('/ws')).toContain(SANDBOX_EXEC_TOOL_NAME);
    const seen: Array<{ url: string; body: Record<string, unknown> }> = [];
    const fetchFn = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body ?? '{}'));
      seen.push({ url: String(input), body });
      if (body.executable === 'rm') return jsonRes(403, { data: null, error: { code: 'EXECUTABLE_NOT_ALLOWED', message: 'rm forbidden' } });
      return jsonRes(200, { data: { exitCode: 0, stdout: 'v22.0.0', stderr: '', executionRunId: 'exec-1' } });
    }) as unknown as typeof fetch;

    const tool = buildSandboxExecTool({
      engineSessionConfig: { baseUrl: 'http://127.0.0.1:48721', fetchFn },
      getEnginePin: () => PIN,
    });
    const ok = await tool.execute('sb-1', { executable: 'node', args: ['-v'], cwd: '.' }, undefined, undefined, undefined as never);
    expect(ok.details).toMatchObject({ ok: true, exitCode: 0, executionRunId: 'exec-1' });
    expect(seen[0]).toEqual({ url: 'http://127.0.0.1:48721/api/engine/sandbox/exec', body: { executable: 'node', args: ['-v'], cwd: '.', run_id: 'run-w6' } });

    const denied = await tool.execute('sb-2', { executable: 'rm', args: ['-rf', '/'] }, undefined, undefined, undefined as never);
    expect(denied.details).toMatchObject({ ok: false, status: 403, errorCode: 'EXECUTABLE_NOT_ALLOWED', isError: true });
    expect((denied.content[0] as { text: string }).text).toContain('403');
  });

  it('SA4E-424: removes raw bash/powershell when enginePin is active, preserves legacy shell when unpinned', async () => {
    const budget = { nCtx: 32768, staticBudget: 8192, historyBudget: 16384, outputReserve: 4096, safetyBuffer: 4096 } as never;
    const pinned = await buildSessionLoadout(budget, { workspaceRoot: '/ws', providerId: 'p' }, () => PIN);
    expect(pinned.baseTools).toContain(SANDBOX_EXEC_TOOL_NAME);
    expect(pinned.loadout.loadout).toContain(SANDBOX_EXEC_TOOL_NAME);
    expect(pinned.baseTools).not.toContain('bash');
    expect(pinned.baseTools).not.toContain('powershell');
    expect(pinned.loadout.loadout).not.toContain('bash');
    expect(pinned.loadout.loadout).not.toContain('powershell');

    const unpinned = await buildSessionLoadout(budget, { workspaceRoot: '/ws', providerId: 'p' }, () => undefined);
    const osShell = process.platform === 'win32' ? 'powershell' : 'bash';
    expect(unpinned.baseTools).toContain(osShell);
    expect(unpinned.loadout.loadout).toContain(osShell);
    expect(unpinned.loadout.loadout).toContain(SANDBOX_EXEC_TOOL_NAME);
  }, 15_000);
});

describe('Wave 6A — Mảnh 3: Run Lifecycle, SSE/Resync forwarding & Resume flow (SA4E-416/423/425)', () => {
  it('records /plans -> /steps -> PATCH /steps/:id -> /finish, emits SSE/resync, and resumes with ResumeSummary', async () => {
    const events: ChatExtToWebviewMessage[] = [];
    const calls: Array<{ method: string; url: string; body?: Record<string, unknown> }> = [];
    const fetchFn = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = init?.method ?? 'GET';
      calls.push({ method, url, body: init?.body ? JSON.parse(String(init.body)) : undefined });
      if (url.endsWith('/plans')) return jsonRes(201, { data: { planId: 'pl-1', runId: 'run-w6', version: 0, status: 'DRAFT' } });
      if (url.endsWith('/steps')) return jsonRes(201, { data: { stepId: 'st-1', runId: 'run-w6', stepIndex: 0, status: 'PENDING' } });
      if (url.endsWith('/steps/st-1')) return jsonRes(200, { data: { stepId: 'st-1', runId: 'run-w6', status: 'DONE' } });
      if (url.endsWith('/finish')) return jsonRes(200, { data: { runId: 'run-w6', status: 'COMPLETED' } });
      if (url.endsWith('/resume')) return jsonRes(200, { data: { state: { events: [{ run_seq: 3 }] }, summary: { runStatus: 'RUNNING', completedSteps: 1 } } });
      return jsonRes(404, { data: null, error: { code: 'NOT_FOUND' } });
    }) as unknown as typeof fetch;

    const gate = new ToolApprovalGate();
    const tracker = new EngineRunLifecycleTracker({
      engineSessionConfig: { baseUrl: 'http://127.0.0.1:48721', getAuthToken: () => 'tok', fetchFn },
      onEvent: (m) => events.push(m),
      approvalGate: gate,
      getMode: () => 'autopilot',
    });

    const cbs = tracker.buildHostCallbacks('tab-1');
    cbs.onEngineEvent({ id: 1, event: 'PATCH_APPLIED', data: { filePath: 'src/a.ts' }, rawData: '{}' });
    expect(events.some((e) => e.type === 'chat:engineEvent' && e.event === 'PATCH_APPLIED')).toBe(true);

    const step = await tracker.beginTurn('tab-1', 'run-w6', 'Implement Wave 6A');
    await tracker.endTurn(step, 'DONE', 'Done');
    const resumed = await tracker.resumeEngineRunForThread('tab-1', 'run-w6');
    expect(resumed?.summary).toEqual({ runStatus: 'RUNNING', completedSteps: 1 });
    expect(events.some((e) => e.type === 'chat:engineResync' && e.runId === 'run-w6')).toBe(true);

    await tracker.finishAllRuns('COMPLETED', 'done');
    expect(calls.map((c) => `${c.method} ${new URL(c.url).pathname}`)).toEqual([
      'POST /api/engine/runs/run-w6/plans',
      'POST /api/engine/runs/run-w6/steps',
      'PATCH /api/engine/runs/run-w6/steps/st-1',
      'GET /api/engine/runs/run-w6/resume',
      'POST /api/engine/runs/run-w6/finish',
    ]);
    gate.dispose();

    const adapterEvents: ChatExtToWebviewMessage[] = [];
    const adapter = new PiWorkflowAdapter({
      mcpManager: { isRunning: () => false, port: null } as never,
      workspaceRoot: '/ws',
      onEvent: (m) => adapterEvents.push(m),
      engineSessionConfig: { baseUrl: 'http://127.0.0.1:48721', fetchFn },
    });
    const adapterResume = await adapter.resumeEngineRunForThread('tab-2', 'run-w6');
    expect(adapterResume?.summary).toEqual({ runStatus: 'RUNNING', completedSteps: 1 });
    expect(adapterEvents.some((e) => e.type === 'chat:engineResync' && e.runId === 'run-w6')).toBe(true);
    adapter.dispose();
  });
});
