/**
 * AC10e (SA4E-372): ChatStateManager persist/restore contract.
 * Persistence moved from workspaceState (3MB limit) to FILE storage
 * (<globalStorageUri>/chat-state.json). Contract:
 * (1) saveChatState writes the FULL payload to the state file — nothing
 *     may be filtered or sliced; workspaceState is no longer written.
 * (2) restoreChatState reads the file and re-emits the ENTIRE active-tab
 *     messages via `tab:updated` — tool entries ride along untouched (only
 *     the engine history mirror slices its own last-20 user/assistant view).
 * (3) Tool toolData {id,name,args,status,result} and assistant {thinking}
 *     shapes pass through a save→restore round-trip intact.
 * (4) One-time migration lifts legacy workspaceState keys into the file
 *     and clears them.
 *
 * Memento + sendToWebview mocked; watcher/RelativePattern mocking pattern
 * mirrors chat-panel/__tests__/chat-state-manager-skills.test.ts.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

vi.mock('vscode', async (importOriginal) => {
  const actual = (await importOriginal()) as Record<string, any>;
  class RelativePattern {
    constructor(public base: string, public pattern: string) {}
  }
  const fakeWatcher = {
    onDidCreate: () => ({ dispose: () => {} }),
    onDidChange: () => ({ dispose: () => {} }),
    onDidDelete: () => ({ dispose: () => {} }),
    dispose: () => {},
  };
  return {
    ...actual,
    RelativePattern,
    workspace: {
      ...(actual.workspace ?? {}),
      createFileSystemWatcher: () => fakeWatcher,
    },
  };
});

import { ChatStateManager } from '../../chat-panel/ChatStateManager';
import { TAB_ID, makeFullMessages, makeMemento, makeTabState } from './helpers/persist-restore-fixtures';

const STATE_FILE = 'chat-state.json'; // must match StateManager's file name

function createManager(root: string, memento: any) {
  const sent: any[] = [];
  const engine = { setChatHistory: vi.fn() };
  const manager = new ChatStateManager(root, memento, { globalStorageUri: { fsPath: root } } as any, (msg: any) => sent.push(msg), () => engine as any);
  return { manager, sent, engine };
}

async function waitForStateFile(root: string) {
  await vi.waitFor(() => {
    expect(fs.existsSync(path.join(root, STATE_FILE))).toBe(true);
  });
}

function readStored(root: string) {
  return JSON.parse(fs.readFileSync(path.join(root, STATE_FILE), 'utf8'));
}

async function waitForTabUpdated(sent: any[]) {
  await vi.waitFor(() => {
    expect(sent.some((m) => m.type === 'tab:updated')).toBe(true);
  });
}

function findTabUpdated(sent: any[]) {
  return sent.find((m) => m.type === 'tab:updated');
}

function findActiveTab(tabMsg: any) {
  return tabMsg.payload.tabs.find((t: any) => t.id === TAB_ID);
}

function expectActiveTabFull(active: any, fullMessages: any[]) {
  expect(active).toBeDefined();
  expect(active.messages).toHaveLength(22); // full array — engine's last-20 does NOT apply here
  expect(active.messages).toEqual(fullMessages);
}

function expectEngineMirrorSliced(engine: any) {
  // The engine mirror IS the only last-20 slice, and only user/assistant.
  expect(engine.setChatHistory).toHaveBeenCalledTimes(1);
  const mirrored = engine.setChatHistory.mock.calls[0][0];
  expect(mirrored).toHaveLength(2); // 1 user + 1 assistant; 20 tools filtered
  expect(mirrored.map((m: any) => m.role)).toEqual(['user', 'assistant']);
}

function expectToolDataIntact(active: any) {
  // Deep-tail look-up: a NON-first entry must survive the round-trip intact.
  const tool = active.messages.find((m: any) => m.toolData && m.toolData.id === 'tc-7');
  expect(tool).toBeDefined();
  expect(tool.toolData).toEqual({
    id: 'tc-7', name: 'control_pwsh', args: { action: 'start' }, status: 'completed', result: 'r7',
  });
}

function expectAssistantThinkingIntact(active: any) {
  const assistant = active.messages.find((m: any) => m.role === 'assistant');
  expect(assistant.nodeId).toBe('pi:c1');
  expect(assistant.thinking).toBe('line one\nline two');
  expect(assistant.thinkingUser).toBe(true);
}

/** Legacy workspaceState keys must be cleared after a successful migration. */
function expectLegacyKeysCleared(memento: any) {
  expect(memento.get('chat.tabs')).toBeUndefined();
  expect(memento.get('chat.activeTabId')).toBeUndefined();
  expect(memento.get('chat.messageHistory')).toBeUndefined();
}

describe('ChatStateManager persist/restore contract (AC10e, SA4E-372)', () => {
  let tmpRoot: string;

  beforeEach(() => {
    tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'ac10e-persist-'));
  });

  afterEach(() => {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  });

  it('saveChatState writes the FULL payload to the state file (nothing filtered/sliced)', async () => {
    const memento = makeMemento();
    const { manager } = createManager(tmpRoot, memento);
    const state = { ...makeTabState(makeFullMessages(), 3), messageHistory: ['1', '2'] };

    await manager.saveChatState(state as any);

    await waitForStateFile(tmpRoot);
    const stored = readStored(tmpRoot);
    expect(stored).toEqual(state); // FULL payload — no filtering, no slicing
    expect(memento.update).not.toHaveBeenCalled(); // file replaces workspaceState for saves
  });

  it('restoreChatState re-emits ALL active-tab messages via tab:updated (tools never filtered/sliced)', async () => {
    const fullMessages = makeFullMessages();
    const state = makeTabState(fullMessages, 22);
    // Seed the state FILE directly — the new source of truth.
    fs.writeFileSync(path.join(tmpRoot, STATE_FILE), JSON.stringify(state), 'utf8');
    const memento = makeMemento();
    const { manager, sent, engine } = createManager(tmpRoot, memento);

    manager.restoreChatState();

    await waitForTabUpdated(sent);
    const tabMsg = findTabUpdated(sent);
    expect(tabMsg.payload.activeTabId).toBe(TAB_ID);
    const active = findActiveTab(tabMsg);
    expectActiveTabFull(active, fullMessages);
    expectEngineMirrorSliced(engine);
  });

  it('tool toolData and assistant thinking shapes survive save→restore intact', async () => {
    const fullMessages = makeFullMessages();
    const state = makeTabState(fullMessages, 22);
    // Round-trip: save writes the file copy, restore reads it back.
    const memento = makeMemento();
    const { manager, sent } = createManager(tmpRoot, memento);
    await manager.saveChatState(state as any);
    // Wait until the save has landed on disk before restoring (no races).
    await waitForStateFile(tmpRoot);
    manager.restoreChatState();

    await waitForTabUpdated(sent);
    const tabMsg = findTabUpdated(sent);
    const active = findActiveTab(tabMsg);
    expectToolDataIntact(active);
    expectAssistantThinkingIntact(active);
  });

  it('one-time migration lifts legacy workspaceState keys into the file and clears them', async () => {
    const legacy = { ...makeTabState(makeFullMessages(), 22), messageHistory: ['1'] };
    const memento = makeMemento({
      'chat.tabs': legacy.tabs,
      'chat.activeTabId': legacy.activeTabId,
      'chat.messageHistory': legacy.messageHistory,
    });
    const { sent } = createManager(tmpRoot, memento);

    await waitForStateFile(tmpRoot);
    const stored = readStored(tmpRoot);
    expect(stored.tabs).toEqual(legacy.tabs);
    expect(stored.activeTabId).toBe(TAB_ID);

    // Legacy keys cleared after successful migration.
    expectLegacyKeysCleared(memento);
    void sent;
  });
});
