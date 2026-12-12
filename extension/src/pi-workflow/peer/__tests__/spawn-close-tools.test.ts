/**
 * SA4E-369 — Unit tests for peer_spawn_tab and peer_close_tab tools.
 * Verifies tab creation, sub-agent persona wiring, task dispatch,
 * tab closure, self-close prevention, and ConversationManager bridging.
 */
import { describe, expect, it, vi } from 'vitest';
import { makeHarness, metaFor, flushTurn, TAB_A, TAB_B } from '../../../__tests__/peer/helpers';
import { buildPeerSpawnTabTool, buildPeerCloseTabTool } from '../tools.js';
import type { PeerTabManager, PeerSpawnedTab } from '../tab-types.js';
import { ConversationManager } from '../../../chat-panel/conversation-manager.js';
import { createConversationTabManager } from '../../../chat-panel/peer-tab-manager.js';

describe('peer_spawn_tab and peer_close_tab tools', () => {
  it('spawn: creates tab in registry with role, capabilities and metadata', async () => {
    const h = makeHarness();
    h.registry.register(TAB_A, metaFor(TAB_A));
    const tool = buildPeerSpawnTabTool(TAB_A, h.bus);
    const res = (await tool.execute('call-1', { role: 'dev-agent', title: 'Feature Dev' })) as any;
    const body = JSON.parse(res.content[0].text);

    expect(body.status).toBe('spawned');
    expect(body.role).toBe('dev-agent');
    expect(body.tabId).toBeTruthy();

    const entry = h.registry.getEntry(body.tabId);
    expect(entry).toBeDefined();
    expect(entry?.agentName).toContain('dev-agent');
    expect(entry?.agentName).toContain('Feature Dev');
    expect(entry?.role).toBe('dev-agent');
    expect(entry?.capabilities).toContain('dev');
  });

  it('spawn: forwards task to tabManager and registers spawned tab', async () => {
    const h = makeHarness();
    h.registry.register(TAB_A, metaFor(TAB_A));
    const created: PeerSpawnedTab[] = [];
    const mockManager: PeerTabManager = {
      createTab: vi.fn(async (opts) => {
        const spawned = { tabId: 'tab-spawned-1', role: opts?.role ?? '', title: opts?.title };
        created.push(spawned);
        return spawned;
      }),
      closeTab: vi.fn(),
      notifyTabCreated: vi.fn(),
    };
    const tool = buildPeerSpawnTabTool(TAB_A, h.bus, mockManager);
    const res = (await tool.execute('call-2', { role: 'qa-agent', title: 'QA Suite' })) as any;
    const body = JSON.parse(res.content[0].text);

    expect(body.tabId).toBe('tab-spawned-1');
    expect(mockManager.createTab).toHaveBeenCalledTimes(1);
    expect(mockManager.notifyTabCreated).toHaveBeenCalledWith(created[0]);
    expect(h.registry.getEntry('tab-spawned-1')?.role).toBe('qa-agent');
  });

  it('spawn: automatically forwards task via bus.send (blocking)', async () => {
    const h = makeHarness();
    h.registry.register(TAB_A, metaFor(TAB_A));
    const tool = buildPeerSpawnTabTool(TAB_A, h.bus);
    const res = (await tool.execute('call-3', {
      role: 'sa-agent',
      task: 'Design architecture',
      async: false,
    })) as any;
    const body = JSON.parse(res.content[0].text);

    expect(body.status).toBe('spawned');
    expect(body.result).toBeDefined();
    expect(body.result.state).toBe('completed');
    expect(body.result.reply).toContain('mock reply');
  });

  it('spawn: automatically forwards task via bus.send (async)', async () => {
    const h = makeHarness();
    h.registry.register(TAB_A, metaFor(TAB_A));
    const tool = buildPeerSpawnTabTool(TAB_A, h.bus);
    const res = (await tool.execute('call-4', {
      role: 'ba-agent',
      task: 'Gather user stories',
      async: true,
    })) as any;
    const body = JSON.parse(res.content[0].text);

    expect(body.status).toBe('spawned');
    expect(body.result).toBeDefined();
    expect(body.result.taskId).toMatch(/^t-/);
    expect(body.result.state).toBe('queued');
  });

  it('spawn: validates empty role and returns PEER_010', async () => {
    const h = makeHarness();
    const tool = buildPeerSpawnTabTool(TAB_A, h.bus);
    const res = (await tool.execute('call-5', { role: '   ' })) as any;
    const body = JSON.parse(res.content[0].text);
    expect(body.error?.code).toBe('PEER_010');
  });

  it('close: closes tab via manager and deregisters from bus', async () => {
    const h = makeHarness();
    h.registry.register(TAB_A, metaFor(TAB_A));
    h.registry.register(TAB_B, metaFor(TAB_B));
    const mockManager: PeerTabManager = {
      createTab: vi.fn(),
      closeTab: vi.fn(),
      notifyTabClosed: vi.fn(),
    };
    const tool = buildPeerCloseTabTool(TAB_A, h.bus, mockManager);
    const res = (await tool.execute('call-6', { tabId: TAB_B })) as any;
    const body = JSON.parse(res.content[0].text);

    expect(body.tabId).toBe(TAB_B);
    expect(body.closed).toBe(true);
    expect(mockManager.closeTab).toHaveBeenCalledWith(TAB_B);
    expect(mockManager.notifyTabClosed).toHaveBeenCalledWith(TAB_B);
    expect(h.registry.getEntry(TAB_B)).toBeUndefined();
  });

  it('close: rejects closing self with PEER_002', async () => {
    const h = makeHarness();
    h.registry.register(TAB_A, metaFor(TAB_A));
    const tool = buildPeerCloseTabTool(TAB_A, h.bus);
    const res = (await tool.execute('call-7', { tabId: TAB_A })) as any;
    const body = JSON.parse(res.content[0].text);
    expect(body.error?.code).toBe('PEER_002');
  });

  it('close: rejects empty tabId with PEER_010', async () => {
    const h = makeHarness();
    const tool = buildPeerCloseTabTool(TAB_A, h.bus);
    const res = (await tool.execute('call-8', { tabId: '' })) as any;
    const body = JSON.parse(res.content[0].text);
    expect(body.error?.code).toBe('PEER_010');
  });

  it('integration: works with ConversationManager via bridge', async () => {
    const h = makeHarness();
    h.registry.register(TAB_A, metaFor(TAB_A));
    const convMgr = new ConversationManager(5, '/test-root');
    const tabBridge = createConversationTabManager(convMgr);

    const spawnTool = buildPeerSpawnTabTool(TAB_A, h.bus, tabBridge);
    const spawnRes = (await spawnTool.execute('call-9', { role: 'dev-agent', title: 'Sub Task' })) as any;
    const spawnBody = JSON.parse(spawnRes.content[0].text);
    const newTabId = spawnBody.tabId;

    expect(convMgr.getTab(newTabId)).toBeDefined();
    expect(convMgr.getTab(newTabId)?.name).toContain('dev-agent');
    expect(convMgr.getTab(newTabId)?.name).toContain('Sub Task');

    const closeTool = buildPeerCloseTabTool(TAB_A, h.bus, tabBridge);
    const closeRes = (await closeTool.execute('call-10', { tabId: newTabId })) as any;
    const closeBody = JSON.parse(closeRes.content[0].text);

    expect(closeBody.closed).toBe(true);
    expect(convMgr.getTab(newTabId)).toBeUndefined();
  });
});
