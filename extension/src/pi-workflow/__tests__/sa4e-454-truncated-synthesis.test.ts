/**
 * SA4E-454 — a synthesis turn that dies `stop=length` (the report truncated
 * mid-table, live `01a290d2`: cut at `| F`) must NEVER reach the user as the
 * final report. The deterministic fallback (worker-findings-index.json +
 * verified-findings.json) is appended as a NEW `-fallback` bubble + persisted,
 * so the user always gets the COMPLETE host-verified report — never a cut `| F`.
 */
import { describe, it, expect, afterEach, vi } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

vi.mock('vscode', () => ({
  workspace: { getConfiguration: vi.fn(() => ({ get: (_k: string, d: unknown) => d, update: vi.fn(async () => undefined) })) },
  window: { createOutputChannel: () => ({ appendLine: vi.fn(), dispose: vi.fn() }) },
}));
vi.mock('../../../debug-logger', () => ({ debugLog: vi.fn(), debugError: vi.fn() }));

import { handleTurnSuccess } from '../pi-workflow-adapter/adapter-session-turn-stream';
import { appendWorkerFindingsIndex } from '../session-host/worker-findings-index';
import { deliveredReportPath } from '../session-host/delivered-report-store';

const workspaces: string[] = [];
afterEach(() => { for (const w of workspaces.splice(0)) fs.rmSync(w, { recursive: true, force: true }); vi.clearAllMocks(); });
const tmpWs = (): string => { const w = fs.mkdtempSync(path.join(os.tmpdir(), 'trunc-')); workspaces.push(w); return w; };

function makeCtx(ws: string) {
  const emitToken = vi.fn(); const emitComplete = vi.fn(); const setOriginTabId = vi.fn(); const endTurn = vi.fn();
  const ctx = {
    workspaceRoot: ws,
    engineLifecycle: { endTurn },
    streamHandler: { setOriginTabId, emitToken, emitComplete },
    store: { getHistory: () => [], setHistory: vi.fn(), save: vi.fn() },
    onEvent: vi.fn(),
  };
  return { ctx: ctx as never, emitToken, emitComplete };
}

const args = (tabId: string) => ({
  originTabId: tabId, chatInput: 'review backend', turnStreamId: 'ts-1', isRetry: false,
  ticketKey: 'T', state: { chatHistory: [] },
} as never);

const outcome = (text: string, stopReason?: string) => ({
  kind: 'done', res: { text, stopReason, toolCalls: [] }, sawToken: true,
  finalStreamId: 'ts-1', continuationPrompts: [], loopKinds: [],
} as never);

const onFallback = (calls: unknown[][]) => calls.find((c) => String(c[2]).endsWith('-fallback'));

describe('SA4E-454 — a stop=length synthesis appends the fallback report', () => {
  it('delivers the COMPLETE fallback to a `-fallback` bubble + persists it (never the cut `| F` alone)', async () => {
    const ws = tmpWs();
    const tabId = 'coord-tab';
    appendWorkerFindingsIndex(tabId, ws, {
      sessionId: tabId, role: 'dev-agent', scope: 'backend/src', round: 1, kbId: 1,
      chars: 40, declaredCount: 1, workerTabId: 'w1', verifier: false,
      createdAt: new Date().toISOString(), verified: true, verifiedCount: 1,
    } as never);
    const { ctx, emitToken, emitComplete } = makeCtx(ws);
    const state = { autoDelegation: '[AUTO-DELEGATION] 3 rounds done' } as never;

    await handleTurnSuccess(ctx, args(tabId), state, tabId, Date.now() - 100, outcome('| Report cut mid-table at | F', 'length'));

    const fb = onFallback(emitToken.mock.calls as unknown as unknown[][]);
    expect(fb).toBeTruthy();
    expect(String(fb![1])).toContain('Báo cáo trước bị cắt'); // the truncation note
    expect(String(fb![1])).not.toContain('| Report cut mid-table'); // the fallback REPLACES the cut, not appends it
    expect(onFallback(emitComplete.mock.calls as unknown as unknown[][])).toBeTruthy();
    expect(fs.existsSync(deliveredReportPath(ws, tabId))).toBe(true); // the COMPLETE report is persisted
  });

  it('a NORMAL turn (stopReason != length) does NOT append a fallback', async () => {
    const ws = tmpWs();
    const { ctx, emitToken } = makeCtx(ws);
    const state = { autoDelegation: '[AUTO-DELEGATION] x' } as never;
    await handleTurnSuccess(ctx, args('t'), state, 't', Date.now() - 100, outcome('Full report here', 'stop'));
    expect(onFallback(emitToken.mock.calls as unknown as unknown[][])).toBeFalsy();
  });

  it('a stop=length turn WITHOUT auto-delegation does NOT append a fallback', async () => {
    const ws = tmpWs();
    const { ctx, emitToken } = makeCtx(ws);
    await handleTurnSuccess(ctx, args('t'), {} as never, 't', Date.now() - 100, outcome('cut | F', 'length'));
    expect(onFallback(emitToken.mock.calls as unknown as unknown[][])).toBeFalsy();
  });
});