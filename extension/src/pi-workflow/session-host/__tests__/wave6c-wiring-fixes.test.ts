/**
 * SA4E-411 Wave 6C — Verification tests for TA Final Wiring Re-Audit fixes:
 *  Fix #1 (SA4E-418 + SA4E-421): REAL DefaultResourceLoader.reload() loads
 *         createSessionEvictionExtension (`context` listener) + agentsFilesOverride
 *         (`engine://repo-map.md` & `engine://scratchpad-format.md`).
 *  Fix #3 (SA4E-423 + SA4E-425): engineRunId persists in tab state across reload
 *         and restoreEngineHistory invokes resumeEngineRunForThread(tabId, runId);
 *         webview handlers process chat:engineEvent / chat:engineResync and attach
 *         runId to chat:resumePipeline.
 */

import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import * as vm from 'node:vm';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { DefaultResourceLoader, SettingsManager } from '@earendil-works/pi-coding-agent';
import type { Message } from '@earendil-works/pi-ai';
import { createSessionEvictionExtension } from '../session-eviction-hook.js';
import {
  applyEngineContextFilesOverride,
  buildScratchpadHintFile,
  ENGINE_REPO_MAP_VIRTUAL_FILE,
  ENGINE_SCRATCHPAD_VIRTUAL_FILE,
} from '../engine-context.js';
import { ChatStateManager } from '../../../chat-panel/ChatStateManager.js';
import type { ChatExtToWebviewMessage } from '../../../chat-panel/message-protocol.js';

const tmpDirs: string[] = [];
afterEach(async () => {
  for (const dir of tmpDirs.splice(0)) await fs.rm(dir, { recursive: true, force: true });
});

async function mkTempDir(prefix: string): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), prefix));
  tmpDirs.push(dir);
  return dir;
}

describe('Wave 6C Fix #1 — Real DefaultResourceLoader.reload() (SA4E-418 + SA4E-421)', () => {
  it('loads createSessionEvictionExtension context hook and engine virtual files into real DefaultResourceLoader', async () => {
    const dir = await mkTempDir('w6c-loader-');
    const engineFiles = [
      { path: ENGINE_REPO_MAP_VIRTUAL_FILE, content: '# RepoMap\n- src/index.ts\n' },
      buildScratchpadHintFile(),
    ];
    const loader = new DefaultResourceLoader({
      cwd: dir,
      agentDir: dir,
      settingsManager: SettingsManager.inMemory(),
      extensionFactories: [createSessionEvictionExtension(1000)],
      agentsFilesOverride: (base) => applyEngineContextFilesOverride(engineFiles, false)(base),
    });

    // Without reload(), SDK DefaultResourceLoader has 0 extensions and 0 virtual engine files.
    expect(loader.getExtensions().extensions).toHaveLength(0);
    expect(loader.getAgentsFiles().agentsFiles.map((f) => f.path)).not.toContain(ENGINE_REPO_MAP_VIRTUAL_FILE);

    await loader.reload();

    const loadedExtensions = loader.getExtensions().extensions;
    const contextHandlers = loadedExtensions.flatMap((ext) => ext.handlers.get('context') ?? []);
    expect(contextHandlers.length).toBeGreaterThanOrEqual(1);

    const agentPaths = loader.getAgentsFiles().agentsFiles.map((f) => f.path);
    expect(agentPaths).toContain(ENGINE_REPO_MAP_VIRTUAL_FILE);
    expect(agentPaths).toContain(ENGINE_SCRATCHPAD_VIRTUAL_FILE);

    // Invoke the real registered context listener to prove eviction executes end-to-end
    // on a stale (already-read) toolResult while respecting DEFECT-LIVE-06 active-batch protection.
    const msgs: Message[] = [
      { role: 'user', content: 'fix', timestamp: 0 } as Message,
      { role: 'assistant', content: [{ type: 'toolCall', id: 'tc-1', name: 'search_symbols', arguments: {} }], timestamp: 0 } as Message,
      { role: 'toolResult', toolCallId: 'tc-1', toolName: 'search_symbols', content: [{ type: 'text', text: 'x'.repeat(2800) }], isError: false, timestamp: 0 } as Message,
      { role: 'assistant', content: [{ type: 'text', text: 'checked symbols' }], timestamp: 0 } as Message,
    ];
    const out = (await contextHandlers[0]({ type: 'context', messages: msgs } as never, {} as never)) as { messages?: Message[] } | undefined;
    const evicted = out?.messages?.find((m) => (m as { toolCallId?: string }).toolCallId === 'tc-1') as { content: Array<{ text: string }> };
    expect(evicted.content[0].text).toBe('[evicted tool_call_id=tc-1]');
  });
});

describe('Wave 6C Fix #3 — engineRunId persistence across reload & webview handlers (SA4E-423 + SA4E-425)', () => {
  it('persists engineRunId into tab state and calls resumeEngineRunForThread(tabId, savedRunId) after reload', async () => {
    const storageDir = await mkTempDir('w6c-state-');
    const wsDir = await mkTempDir('w6c-ws-');
    const context = { globalStorageUri: { fsPath: storageDir } } as never;
    const resumeSpy = vi.fn(async () => undefined);
    const setHistorySpy = vi.fn();
    const fakeEngine = { resumeEngineRunForThread: resumeSpy, setChatHistory: setHistorySpy } as never;

    const mgr1 = new ChatStateManager(wsDir, undefined, context, () => {}, () => fakeEngine);
    await mgr1.saveChatState({
      tabs: [{ id: 'tab-42', name: 'Chat 1', messages: [], tokenCount: 0, maxTokens: 128000 }],
      activeTabId: 'tab-42',
    });
    await mgr1.setEngineRunIdForTab('tab-42', 'run-persisted-99');
    // Racing save from webview without engineRunId must NOT erase persisted engineRunId.
    await mgr1.saveChatState({
      tabs: [{ id: 'tab-42', name: 'Chat 1', messages: [{ role: 'user', content: 'hi' }], tokenCount: 10, maxTokens: 128000 }],
      activeTabId: 'tab-42',
    });
    mgr1.dispose();

    const saved = JSON.parse(await fs.readFile(path.join(storageDir, 'chat-state.json'), 'utf8'));
    expect(saved.tabs[0].engineRunId).toBe('run-persisted-99');

    // Simulate reload with a fresh ChatStateManager instance reading disk state.
    const sent: ChatExtToWebviewMessage[] = [];
    const mgr2 = new ChatStateManager(wsDir, undefined, context, (m) => sent.push(m), () => fakeEngine);
    await mgr2.restoreChatState();
    mgr2.dispose();

    expect(resumeSpy).toHaveBeenCalledWith('tab-42', 'run-persisted-99');
    const tabUpdated = sent.find((m) => m.type === 'tab:updated') as { payload?: { tabs?: Array<{ engineRunId?: string }> } } | undefined;
    expect(tabUpdated?.payload?.tabs?.[0]?.engineRunId).toBe('run-persisted-99');
  });

  it('webview handles chat:engineEvent / chat:engineResync and attaches runId to chat:resumePipeline', async () => {
    const posted: unknown[] = [];
    const listeners: Array<(e: { data: unknown }) => void> = [];
    const makeEl = () => {
      const clickHandlers: Array<() => void> = [];
      const el: Record<string, unknown> = {
        className: '', textContent: '', children: [] as unknown[], style: {},
        appendChild(c: unknown) { (el.children as unknown[]).push(c); return c; },
        remove() { /* noop */ },
        addEventListener(ev: string, fn: () => void) { if (ev === 'click') clickHandlers.push(fn); },
        click() { for (const fn of clickHandlers) fn(); },
      };
      return el;
    };
    const workingCalls: Array<[boolean, string | undefined]> = [];
    const saveDisk = vi.fn();
    const tab = { id: 'tab-web', name: 'Chat 1', messages: [], tokenCount: 0, maxTokens: 128000 };
    const ChatState: Record<string, unknown> = {
      vscode: { postMessage: (m: unknown) => posted.push(m) },
      messagesEl: makeEl(), statusEl: makeEl(), workingText: makeEl(),
      tabs: [tab], activeTabId: 'tab-web',
      getTab: (id: string) => (id === tab.id ? tab : null),
      getMessageTargetTabId: (m: { originTabId?: string }) => m.originTabId || 'tab-web',
      setWorking: (active: boolean, label?: string) => workingCalls.push([active, label]),
      showMessages: () => {}, scrollToBottom: () => {}, saveStateToDisk: saveDisk,
      appendMessage: () => {}, appendBlock: () => {},
    };
    const sandbox = {
      window: { ChatState, addEventListener: (ev: string, fn: (e: { data: unknown }) => void) => { if (ev === 'message') listeners.push(fn); } },
      document: { createElement: () => makeEl() },
      console,
    };
    const assetsDir = path.resolve(__dirname, '../../../../webview-assets/chat');
    for (const file of ['chat-pipeline.js', 'chat-inbox.js']) {
      vm.runInNewContext(await fs.readFile(path.join(assetsDir, file), 'utf8'), sandbox);
    }

    listeners[0]({ data: { type: 'chat:engineEvent', id: 1, event: 'PATCH_APPLIED', runId: 'run-web-1', data: {}, originTabId: 'tab-web' } });
    expect((tab as { engineRunId?: string }).engineRunId).toBe('run-web-1');
    expect(saveDisk).toHaveBeenCalledTimes(1);
    expect(workingCalls).toContainEqual([true, 'Engine: PATCH_APPLIED']);

    listeners[0]({ data: { type: 'chat:engineResync', runId: 'run-web-2', summary: { runStatus: 'RUNNING' }, originTabId: 'tab-web' } });
    expect((tab as { engineRunId?: string }).engineRunId).toBe('run-web-2');
    expect(workingCalls).toContainEqual([false, undefined]);

    listeners[0]({ data: { type: 'chat:resumePrompt', threadId: 'tab-web', ticketKey: 'SA4E-411', phase: 'impl' } });
    const promptEl = (ChatState.messagesEl as { children: Array<{ children: Array<{ textContent: string; click: () => void }> }> }).children[0];
    promptEl.children.find((c) => c.textContent === 'Resume')!.click();
    expect(posted).toContainEqual({ type: 'chat:resumePipeline', threadId: 'tab-web', runId: 'run-web-2' });
  });
});
