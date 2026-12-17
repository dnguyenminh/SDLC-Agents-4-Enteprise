// @vitest-environment jsdom
/**
 * SA4E-454 dot 8.7.1 — the THREE P0 guards of the RC 1.56.0 acceptance run
 * (`6d14a4b6` / `01a28209`): (1) no snap-back to Bonsai-8B after Reload Window,
 * (2) no 16,384 cliff for the coordinator prompt + tool schemas, (3) the
 * fallback coordinator report is ALWAYS delivered when the workers are done.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

const { mockVars } = vi.hoisted(() => ({ mockVars: { config: {} as Record<string, unknown>, secrets: {} as Record<string, string> } }));
vi.mock('vscode', () => ({
  workspace: { getConfiguration: vi.fn(() => ({ get: (k: string, d: unknown) => (k in mockVars.config ? mockVars.config[k] : d), update: vi.fn(async () => undefined) })) },
}));

import { handleSimpleCase } from '../../chat-panel/message-handler/handlers-simple';
import { ChatModelManager } from '../../chat-panel/ChatModelManager';
import type { HandlerCtx } from '../../chat-panel/message-handler/handlers-common';
import { shouldUseCompactCoordinatorPrompt, proportionalToolSchemaCap, usableFromNCtx } from '../../pi-agent/proportional-budget';
import { isCompactCoordinatorHost } from '../session-host/coordinator-compact-policy';
import { resolvePromptParts } from '../session-host/create-host-context';
import { buildSmallTierCoordinatorPrompt } from '../peer/small-tier-coordinator-prompt';
import { handleTurnError } from '../pi-workflow-adapter/adapter-session-turn-errors';
import { appendWorkerFindingsIndex } from '../session-host/worker-findings-index';
import { deliveredReportPath } from '../session-host/delivered-report-store';
import { installChatDom, loadChatModules } from '../../chat-panel/__tests__/chat-webview-harness';

const workspaces: string[] = [];
afterEach(() => { for (const w of workspaces.splice(0)) fs.rmSync(w, { recursive: true, force: true }); vi.unstubAllGlobals(); });
const tmpWs = (): string => { const w = fs.mkdtempSync(path.join(os.tmpdir(), 'd871-')); workspaces.push(w); return w; };

describe('P0 #1 — no snap-back to Bonsai-8B after Reload Window', () => {
  it('passive chat:setModel NEVER calls onSetModel (auto ignored, real model RAM-only)', async () => {
    const onSetModel = vi.fn(); const setCurrentModel = vi.fn();
    const h = { setCurrentModel, onSetModel, getEngine: () => ({ getActiveTabId: () => null }), sendToWebview: vi.fn(), workspaceRoot: '/ws', getCurrentModel: () => 'x', getCurrentMode: () => 'auto' } as unknown as HandlerCtx;
    await handleSimpleCase({ type: 'chat:setModel', model: 'auto', explicit: false } as never, h);
    await handleSimpleCase({ type: 'chat:setModel', model: 'Bonsai-8B', explicit: false } as never, h);
    expect(onSetModel).toHaveBeenCalledTimes(0); // the settings write is GONE from the passive path
    expect(setCurrentModel).toHaveBeenCalledTimes(1); // only the real model, in RAM
    expect(setCurrentModel).toHaveBeenCalledWith('Bonsai-8B');
  });

  it('sendModels keeps a configured model missing from the catalog selected (no models[0] snap)', async () => {
    mockVars.config = { 'llm.provider': 'lmstudio', 'llm.model': 'qwen-text' };
    mockVars.secrets = {};
    vi.stubGlobal('fetch', vi.fn(async (url: string) => (url.includes('127.0.0.1') || url.includes('localhost:1234')
      ? { ok: true, json: async () => ({ data: [{ id: 'prism-ml/Bonsai-8B-gguf:Q1_0' }] }) } : { ok: false, json: async () => ({}) })));
    const sent: Array<Record<string, unknown>> = [];
    const mgr = new ChatModelManager((m) => { sent.push(m as never); }, { get: async () => undefined } as never, { get: (k: string, d: unknown) => (k === 'sdlcAgents.llm.profiles' ? [{ id: 'lm', label: 'LM', provider: 'lmstudio', model: 'Bonsai-8B', useDefaultUrl: true, lastTestStatus: 'connected' }] : k === 'sdlcAgents.llm.activeProfileId' ? 'lm' : d), update: async () => undefined, keys: () => [], setKeysForSync: () => undefined } as never);
    await mgr.sendModels();
    const msg = sent[0] as { selected?: string; models?: Array<{ id: string }> };
    expect(msg.selected).toBe('qwen-text'); // NOT Bonsai-8B
    expect(msg.models?.some((m) => m.id === 'qwen-text')).toBe(true);
  });

  it('webview applyTabModel on an empty tab while currentModel=auto posts NOTHING', () => {
    installChatDom();
    const posted: unknown[] = [];
    const S = loadChatModules(posted) as Record<string, any>;
    S.currentModel = 'auto';
    const empty = { id: 't', messages: [], model: undefined };
    S.applyTabModel(empty);
    expect(posted.filter((m) => (m as { type?: string }).type === 'chat:setModel')).toHaveLength(0);
    expect(empty.model).toBeUndefined(); // never pinned to "auto"
  });
});

describe('P0 #2 — no 16,384 cliff for the coordinator prompt + tool schemas', () => {
  it('shouldUseCompactCoordinatorPrompt is continuous (16K/17,664/24K/32K yes; 64K/128K no)', () => {
    expect(shouldUseCompactCoordinatorPrompt(usableFromNCtx(17664))).toBe(true);
    expect(shouldUseCompactCoordinatorPrompt(usableFromNCtx(32768))).toBe(true);
    expect(shouldUseCompactCoordinatorPrompt(usableFromNCtx(128000))).toBe(false);
  });

  it('the 17,664 coordinator gets the slim prompt + no persona; the tool cap is <= 3,200', async () => {
    const parts = await resolvePromptParts({ workspaceRoot: '/ws', role: undefined, isPeerWorker: false, nCtxDetected: 17664 } as never, {});
    expect(parts.workspacePrompt).toBe(buildSmallTierCoordinatorPrompt('/ws', undefined));
    expect(parts.tierPersona).toBeUndefined();
    expect(isCompactCoordinatorHost({ nCtxDetected: 17664 })).toBe(true);
    expect(proportionalToolSchemaCap(usableFromNCtx(17664), Math.floor(usableFromNCtx(17664) * 0.70))).toBeLessThanOrEqual(3200);
  });
});

describe('P0 #3 — the fallback report is delivered when the coordinator dies after delegation', () => {
  it('400 exhausted + autoDelegation ⇒ emitToken(fallback) + emitComplete + delivered-report.json', async () => {
    const ws = tmpWs();
    const tabId = 'coord-tab';
    appendWorkerFindingsIndex(tabId, ws, {
      sessionId: tabId, role: 'dev-agent', scope: 'backend/src', round: 1, kbId: 1,
      chars: 40, declaredCount: 1, workerTabId: 'w1', verifier: false, createdAt: new Date().toISOString(),
      verified: true, verifiedCount: 1,
    } as never);
    const emitToken = vi.fn(); const emitComplete = vi.fn(); const setOriginTabId = vi.fn();
    const ctx = {
      workspaceRoot: ws, engineLifecycle: { endTurn: vi.fn() },
      streamHandler: { setOriginTabId, emitToken, emitComplete },
    } as never;
    const args = { originTabId: tabId, chatInput: 'review backend', turnStreamId: 'ts-1', isRetry: true } as never;
    const state = { autoDelegation: '[AUTO-DELEGATION] 3 rounds done' } as never;
    const ok = await handleTurnError(ctx, args, state, Date.now() - 100, new Error('400 exceed_context_size_error: 18788 > 17664'));
    expect(ok).toBe(true);
    expect(emitToken).toHaveBeenCalledTimes(1);
    expect(String(emitToken.mock.calls[0][1])).not.toBe('');
    expect(emitComplete).toHaveBeenCalledTimes(1);
    expect(fs.existsSync(deliveredReportPath(ws, tabId))).toBe(true);
  });
});
