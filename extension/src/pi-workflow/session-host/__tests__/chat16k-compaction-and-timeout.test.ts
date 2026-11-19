/**
 * DEFECT-CHAT16K-10 & DEFECT-CHAT16K-11 — Unit tests:
 *  - CHAT16K-10: small tier (<= 16K) disables SDK built-in LLM auto-compaction
 *    purely in-memory (`getCompactionEnabled() === false`, `getCompactionSettings().enabled === false`)
 *    without ever calling `setCompactionEnabled` (no disk write); medium/large keeps default.
 *  - CHAT16K-11: `runProgrammaticChatPrompt` calls `cancelTurn(tabId)` exactly once on timeout
 *    before resolving `{ ok: false, errors: ['TIMEOUT: ...'] }`.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { SettingsManager } from '@earendil-works/pi-coding-agent';
import { disableCompactionInMemory } from '../session-eviction-hook.js';
import { runProgrammaticChatPrompt } from '../../../chat-panel/chat-panel-provider/programmatic-chat.js';

const { capturedSettingsManagers } = vi.hoisted(() => ({
  capturedSettingsManagers: [] as Array<{
    getCompactionEnabled?: () => boolean;
    getCompactionSettings?: (m?: unknown) => { enabled: boolean; reserveTokens?: number; keepRecentTokens?: number };
  }>,
}));

vi.mock('@earendil-works/pi-coding-agent', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@earendil-works/pi-coding-agent')>();
  return {
    ...actual,
    getAgentDir: () => '/tmp/pi-chat16k-10',
    ModelRuntime: {
      create: async () => ({
        setRuntimeApiKey: vi.fn(),
        registerProvider: vi.fn(),
        getModel: () => ({ id: 'qwen-text', maxTokens: 4096 }),
        getModels: () => [{ id: 'qwen-text', maxTokens: 4096 }],
      }),
    },
    SessionManager: { create: () => ({ getSessionFile: () => '/tmp/s.jsonl' }) },
    DefaultResourceLoader: class { constructor() {} },
    createAgentSession: vi.fn(async (opts: { settingsManager: unknown }) => {
      capturedSettingsManagers.push(opts.settingsManager as never);
      return { session: { subscribe: () => () => {}, prompt: async () => {} } };
    }),
  };
});

vi.mock('../../pi-extension-runtime.js', () => ({
  getPiExtensionEntries: vi.fn(() => []),
  getPiExtensionAgentTools: vi.fn(async () => ({ tools: [], loaded: [], skipped: [] })),
}));

import { createHost } from '../create-host.js';

describe('DEFECT-CHAT16K-10 — Disable SDK LLM Auto-Compaction In-Memory on Small Tier', () => {
  beforeEach(() => {
    capturedSettingsManagers.length = 0;
  });

  it('wraps real SettingsManager purely in-memory without calling setCompactionEnabled or mutating original', () => {
    const raw = SettingsManager.inMemory();
    const setSpy = vi.spyOn(raw, 'setCompactionEnabled');
    expect(raw.getCompactionEnabled()).toBe(true);
    expect(raw.getCompactionSettings().enabled).toBe(true);

    const wrapped = disableCompactionInMemory(raw);
    expect(wrapped.getCompactionEnabled()).toBe(false);
    const settings = wrapped.getCompactionSettings();
    expect(settings.enabled).toBe(false);
    expect(typeof settings.reserveTokens).toBe('number');
    expect(typeof settings.keepRecentTokens).toBe('number');
    // Original instance untouched and zero disk writes
    expect(setSpy).not.toHaveBeenCalled();
    expect(raw.getCompactionEnabled()).toBe(true);
  });

  it('createHost disables compaction in-memory on 16K small tier and preserves it on 32K medium tier', async () => {
    const sm16 = SettingsManager.inMemory();
    const setSpy16 = vi.spyOn(sm16, 'setCompactionEnabled');
    const host16 = await createHost({
      workspaceRoot: '/ws',
      providerId: 'anthropic',
      apiKey: 'k',
      nCtxDetected: 16384,
      settingsManager: sm16,
    });
    expect(capturedSettingsManagers[0]?.getCompactionEnabled?.()).toBe(false);
    expect(capturedSettingsManagers[0]?.getCompactionSettings?.().enabled).toBe(false);
    expect(setSpy16).not.toHaveBeenCalled();
    expect(sm16.getCompactionEnabled()).toBe(true);
    host16.dispose();

    const sm32 = SettingsManager.inMemory();
    const host32 = await createHost({
      workspaceRoot: '/ws',
      providerId: 'anthropic',
      apiKey: 'k',
      nCtxDetected: 32768,
      settingsManager: sm32,
    });
    expect(capturedSettingsManagers[1]?.getCompactionEnabled?.()).toBe(true);
    expect(capturedSettingsManagers[1]?.getCompactionSettings?.().enabled).toBe(true);
    host32.dispose();
  });
});

describe('DEFECT-CHAT16K-11 — Cancel In-Flight Turn on runProgrammaticChatPrompt Timeout', () => {
  it('invokes cancelTurn(tabId) exactly once before returning ok:false on timeout', async () => {
    const order: string[] = [];
    const cancelTurn = vi.fn((tabId: string) => { order.push(`cancel:${tabId}`); });

    const res = await runProgrammaticChatPrompt(
      'hung prompt',
      {
        onEngineMessage: () => ({ dispose: () => { order.push('disposed'); } }),
        routeMessage: () => { /* never settles */ },
        resolveTabId: (req) => req ?? 'CHAT',
        cancelTurn,
      },
      { tabId: 'tab-timeout-1', timeoutMs: 25 },
    );

    expect(cancelTurn).toHaveBeenCalledTimes(1);
    expect(cancelTurn).toHaveBeenCalledWith('tab-timeout-1');
    expect(order[0]).toBe('cancel:tab-timeout-1');
    expect(res.ok).toBe(false);
    expect(res.errors[0]).toMatch(/TIMEOUT: chat turn exceeded 25ms/);
  });

  it('still resolves cleanly with ok:false if cancelTurn throws', async () => {
    const cancelTurn = vi.fn(() => { throw new Error('cancel boom'); });
    const res = await runProgrammaticChatPrompt(
      'hung prompt 2',
      {
        onEngineMessage: () => ({ dispose: () => {} }),
        routeMessage: () => {},
        resolveTabId: () => 'tab-2',
        cancelTurn,
      },
      { timeoutMs: 20 },
    );
    expect(cancelTurn).toHaveBeenCalledTimes(1);
    expect(res.ok).toBe(false);
    expect(res.errors[0]).toContain('TIMEOUT');
  });
});
