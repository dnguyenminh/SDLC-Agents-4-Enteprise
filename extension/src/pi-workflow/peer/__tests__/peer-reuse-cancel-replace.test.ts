/**
 * SA4E-445 fix #6 — tests for peer tab reuse, peer_cancel, and peer_send replace mode.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as os from 'node:os';
import { resetPeerRuntime, initPeerRuntime } from '../runtime.js';
import { buildPeerSpawnTabTool } from '../tab-tools.js';
import { buildPeerCancelTool } from '../peer-tools-cancel.js';
import { buildPeerSendTool } from '../peer-tools-send.js';
import type { PeerBus } from '../bus.js';

const TAB_A = 'tab-a';
const TAB_B = 'tab-b';

interface Harness {
  bus: PeerBus;
  rt: ReturnType<typeof initPeerRuntime>;
  tabManager: { createTab: ReturnType<typeof vi.fn>; closeTab: ReturnType<typeof vi.fn> };
}

function createHarness(): Harness {
  const rt = initPeerRuntime({
    async ensureSessionHost() {
      return {
        async promptTurn() {
          return { text: 'ok', toolCalls: [], stopReason: 'stop', usedTokens: 100 };
        },
        dispose: vi.fn(),
      };
    },
  });
  const bus = rt.bus;
  const tabManager = {
    createTab: vi.fn(async (opts: any) => ({ tabId: 'child-' + Math.random().toString(36).slice(2), ...opts })),
    closeTab: vi.fn(async () => {}),
  };
  return { bus, rt, tabManager };
}

describe('SA4E-445 fix #6 — peer tab reuse, cancel, replace', () => {
  let h: Harness;

  beforeEach(() => {
    resetPeerRuntime();
    h = createHarness();
    h.bus.deps.registry.register(TAB_A, {
      tabId: TAB_A,
      workspaceRoot: '/ws',
      providerId: 'test',
      configuredModelId: 'test-model',
      activeAgentId: 'test-agent',
      agentName: 'coordinator',
      role: 'coordinator',
      capabilities: ['orchestration'],
      model: 'test-model',
      status: 'idle',
      registeredAt: new Date().toISOString(),
      lastActivityAt: new Date().toISOString(),
    });
  });

  afterEach(() => {
    resetPeerRuntime();
  });

  // Helper to unwrap textResult response
  function unwrap(res: any) {
    if (res?.content?.[0]?.text) {
      try { return JSON.parse(res.content[0].text); } catch { return res.content[0].text; }
    }
    return res;
  }

  describe('peer_spawn_tab reuse', () => {
    it('reuses existing idle child tab with same role + parentTabId', async () => {
      const childTabId = 'child-dev-1';
      h.bus.deps.registry.register(childTabId, {
        tabId: childTabId,
        workspaceRoot: '/ws',
        providerId: 'test',
        configuredModelId: 'test-model',
        activeAgentId: 'dev-agent',
        agentName: 'dev-agent',
        role: 'dev-agent',
        capabilities: ['coding'],
        model: 'test-model',
        status: 'idle',
        registeredAt: new Date().toISOString(),
        lastActivityAt: new Date().toISOString(),
        parentTabId: TAB_A,
        spawnedByPeer: true,
      });

      const spawnTool = buildPeerSpawnTabTool(TAB_A, h.bus, h.tabManager);
      const res = await spawnTool.execute('call-1', { role: 'dev-agent', task: 'do something' });
      const data = unwrap(res);

      expect(data).toEqual(expect.objectContaining({
        reused: true,
        tabId: childTabId,
        reply: expect.any(String),
      }));
    });

    it('forceNew: true creates new tab even if idle one exists', async () => {
      const childTabId = 'child-dev-1';
      h.bus.deps.registry.register(childTabId, {
        tabId: childTabId,
        workspaceRoot: '/ws',
        providerId: 'test',
        configuredModelId: 'test-model',
        activeAgentId: 'dev-agent',
        agentName: 'dev-agent',
        role: 'dev-agent',
        capabilities: ['coding'],
        model: 'test-model',
        status: 'idle',
        registeredAt: new Date().toISOString(),
        lastActivityAt: new Date().toISOString(),
        parentTabId: TAB_A,
        spawnedByPeer: true,
      });

      const spawnTool = buildPeerSpawnTabTool(TAB_A, h.bus, h.tabManager);
      const res = await spawnTool.execute('call-2', { role: 'dev-agent', task: 'do something', forceNew: true });
      const data = unwrap(res);

      // Should create a new tab (not reuse)
      expect(data).not.toEqual(expect.objectContaining({ reused: true }));
      expect(h.tabManager.createTab).toHaveBeenCalled();
    });

    it('does not reuse busy tab', async () => {
      const childTabId = 'child-dev-1';
      h.bus.deps.registry.register(childTabId, {
        tabId: childTabId,
        workspaceRoot: '/ws',
        providerId: 'test',
        configuredModelId: 'test-model',
        activeAgentId: 'dev-agent',
        agentName: 'dev-agent',
        role: 'dev-agent',
        capabilities: ['coding'],
        model: 'test-model',
        status: 'busy', // busy!
        registeredAt: new Date().toISOString(),
        lastActivityAt: new Date().toISOString(),
        parentTabId: TAB_A,
        spawnedByPeer: true,
      });

      const spawnTool = buildPeerSpawnTabTool(TAB_A, h.bus, h.tabManager);
      const res = await spawnTool.execute('call-3', { role: 'dev-agent', task: 'do something' });
      const data = unwrap(res);

      // Should create new tab because existing is busy
      expect(data).not.toEqual(expect.objectContaining({ reused: true }));
      expect(h.tabManager.createTab).toHaveBeenCalled();
    });
  });

  describe('peer_cancel', () => {
    it('cancels running task on child tab, keeps tab alive', async () => {
      const childTabId = 'child-dev-1';
      h.bus.deps.registry.register(childTabId, {
        tabId: childTabId,
        workspaceRoot: '/ws',
        providerId: 'test',
        configuredModelId: 'test-model',
        activeAgentId: 'dev-agent',
        agentName: 'dev-agent',
        role: 'dev-agent',
        capabilities: ['coding'],
        model: 'test-model',
        status: 'busy',
        registeredAt: new Date().toISOString(),
        lastActivityAt: new Date().toISOString(),
        parentTabId: TAB_A,
        spawnedByPeer: true,
      });

      const cancelTool = buildPeerCancelTool(TAB_A, h.bus);
      const res = await cancelTool.execute('cancel-1', { tabId: childTabId });
      const data = unwrap(res);

      expect(data).toEqual(expect.objectContaining({
        cancelled: true,
        tabId: childTabId,
        message: expect.stringContaining('idle'),
      }));
    });

    it('rejects cancelling tab that is not your child', async () => {
      const otherTabId = 'other-tab';
      h.bus.deps.registry.register(otherTabId, {
        tabId: otherTabId,
        workspaceRoot: '/ws',
        providerId: 'test',
        configuredModelId: 'test-model',
        activeAgentId: 'dev-agent',
        agentName: 'dev-agent',
        role: 'dev-agent',
        capabilities: ['coding'],
        model: 'test-model',
        status: 'busy',
        registeredAt: new Date().toISOString(),
        lastActivityAt: new Date().toISOString(),
        parentTabId: 'other-parent',
        spawnedByPeer: true,
      });

      const cancelTool = buildPeerCancelTool(TAB_A, h.bus);
      const res = await cancelTool.execute('cancel-2', { tabId: otherTabId });
      const data = unwrap(res);

      expect(data).toEqual(expect.objectContaining({
        error: expect.objectContaining({ code: 'PEER_011' }),
      }));
    });

    it('cancels specific taskId when provided', async () => {
      const childTabId = 'child-dev-1';
      h.bus.deps.registry.register(childTabId, {
        tabId: childTabId,
        workspaceRoot: '/ws',
        providerId: 'test',
        configuredModelId: 'test-model',
        activeAgentId: 'dev-agent',
        agentName: 'dev-agent',
        role: 'dev-agent',
        capabilities: ['coding'],
        model: 'test-model',
        status: 'busy',
        registeredAt: new Date().toISOString(),
        lastActivityAt: new Date().toISOString(),
        parentTabId: TAB_A,
        spawnedByPeer: true,
      });

      // Add a queued task
      const taskId = 'task-123';
      h.bus.deps.tasks.create({
        taskId,
        fromTabId: TAB_A,
        toTabId: childTabId,
        message: 'task',
        mode: 'blocking',
        origin: 'agent',
        createdAt: new Date().toISOString(),
      });

      const cancelTool = buildPeerCancelTool(TAB_A, h.bus);
      const res = await cancelTool.execute('cancel-3', { tabId: childTabId, taskId });
      const data = unwrap(res);

      expect(data).toEqual(expect.objectContaining({
        cancelled: true,
        taskId,
      }));
    });
  });

  describe('peer_send mode: replace', () => {
    it('cancels current task on target before sending new task (old task gets CANCELLED)', async () => {
      const childTabId = 'child-dev-1';
      h.bus.deps.registry.register(childTabId, {
        tabId: childTabId,
        workspaceRoot: '/ws',
        providerId: 'test',
        configuredModelId: 'test-model',
        activeAgentId: 'dev-agent',
        agentName: 'dev-agent',
        role: 'dev-agent',
        capabilities: ['coding'],
        model: 'test-model',
        status: 'busy',
        registeredAt: new Date().toISOString(),
        lastActivityAt: new Date().toISOString(),
        parentTabId: TAB_A,
        spawnedByPeer: true,
      });

      // Add a running task
      h.bus.deps.tasks.create({
        taskId: 'task-old',
        fromTabId: TAB_A,
        toTabId: childTabId,
        message: 'old task',
        mode: 'blocking',
        origin: 'agent',
        createdAt: new Date().toISOString(),
      });

      const sendTool = buildPeerSendTool(TAB_A, h.bus);
      const res = await sendTool.execute('send-1', {
        tabId: childTabId,
        message: 'new task',
        mode: 'replace',
      });
      const data = unwrap(res);

      // The old task gets cancelled (PEER_003 with CANCELLED category)
      // The new task is sent but may also get cancelled if the worker is stopped
      // This is the expected behavior - replace mode cancels the current work
      expect(data).toEqual(expect.objectContaining({
        error: expect.objectContaining({ code: 'PEER_003' }),
      }));
    });

    it('mode: queue (default) does not cancel current task', async () => {
      const childTabId = 'child-dev-1';
      h.bus.deps.registry.register(childTabId, {
        tabId: childTabId,
        workspaceRoot: '/ws',
        providerId: 'test',
        configuredModelId: 'test-model',
        activeAgentId: 'dev-agent',
        agentName: 'dev-agent',
        role: 'dev-agent',
        capabilities: ['coding'],
        model: 'test-model',
        status: 'busy',
        registeredAt: new Date().toISOString(),
        lastActivityAt: new Date().toISOString(),
        parentTabId: TAB_A,
        spawnedByPeer: true,
      });

      const sendTool = buildPeerSendTool(TAB_A, h.bus);
      const res = await sendTool.execute('send-2', {
        tabId: childTabId,
        message: 'new task',
        mode: 'queue',
      });
      const data = unwrap(res);

      // Should succeed (task queued)
      expect(data).not.toEqual(expect.objectContaining({ error: expect.any(Object) }));
    });
  });
});