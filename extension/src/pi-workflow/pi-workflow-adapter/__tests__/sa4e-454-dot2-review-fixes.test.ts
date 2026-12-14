/**
 * SA4E-454 Đợt 2 — review fix #1: a turn that settles SUCCESSFULLY clears the
 * tab's 429 cooldown (`note429TurnSuccess` inside `handleTurnSuccess`), so a
 * recovered rate limit does not keep downgrading later turns.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('vscode', () => ({}));
vi.mock('../../../debug-logger', () => ({ debugLog: vi.fn(), debugError: vi.fn() }));
vi.mock('../../session-host/registry.js', () => ({
  evictSessionHost: vi.fn(), abortSessionHost: vi.fn(async () => false),
  ensureSessionHost: vi.fn(), clearSessionHostCache: vi.fn(),
}));
vi.mock('../../peer/session-gateway-state.js', () => ({
  getProviderContext: () => undefined, learnNCtx: () => undefined,
}));
vi.mock('../adapter-session-turn-host.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../adapter-session-turn-host.js')>();
  return {
    ...actual,
    readTurnProviderConfig: vi.fn(async () => ({ providerId: 'anthropic', configuredModelId: 'main' })),
    providerKeyMissing: () => false,
    createTurnHost: vi.fn(async () => ({
      promptTurn: vi.fn(async () => ({ text: 'ok', toolCalls: [] })),
      setCoordinatorGate: vi.fn(),
      getEnginePin: () => undefined,
    })),
  };
});
vi.mock('../session-turn-stream-loop.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../session-turn-stream-loop.js')>();
  return {
    ...actual,
    runStreamLoopTurn: vi.fn(async () => ({
      kind: 'done',
      res: { text: 'done answer', toolCalls: [], sessionFile: undefined },
      sawToken: true,
      finalStreamId: 'stream-1',
      continuationPrompts: [],
      loopKinds: ['initial'],
    })),
  };
});

import { runSessionTurn } from '../adapter-session-turn-stream.js';
import { clear429State, record429Hit } from '../adapter-session-429.js';

function makeCtx() {
  return {
    workspaceRoot: '/ws',
    mcpBridge: {} as never,
    engineLifecycle: { beginTurn: vi.fn(async () => undefined), endTurn: vi.fn(async () => undefined) },
    streamHandler: {
      setOriginTabId: vi.fn(), emitToken: vi.fn(), emitComplete: vi.fn(), flush: vi.fn(),
    },
    store: { getHistory: () => [], setHistory: vi.fn(), save: vi.fn() },
    contextProbeState: { probeDone: true, detectedWindow: 32768 },
    onEvent: vi.fn(),
    getDetectedContextWindow: () => 32768,
    detectContextWindowEarly: vi.fn(async () => undefined),
    maybeAutoDelegate: vi.fn(async () => undefined),
    postToolLiveEvent: vi.fn(),
    retryTurn: vi.fn(async () => true),
  } as never;
}

function makeArgs(tabId: string) {
  return {
    state: { currentPhase: 'implementation' },
    chatInput: 'do it', ticketKey: 'SA4E-454', role: 'sm-agent',
    timeoutMs: 0, turnStreamId: 'stream-1', originTabId: tabId, isRetry: false,
  } as never;
}

describe('SA4E-454 Đợt 2 review fix #1 — success clears the 429 cooldown', () => {
  beforeEach(() => { vi.clearAllMocks(); });

  it('runSessionTurn success ⇒ the tab 429 cooldown is cleared (next hit starts at attempt 1)', async () => {
    const tabId = 'tab-fix1-success';
    clear429State(tabId);
    record429Hit(tabId);
    record429Hit(tabId); // attempt 2 — cooldown active
    expect(record429Hit(tabId).attempt).toBe(3);

    const handled = await runSessionTurn(makeCtx(), makeArgs(tabId));
    expect(handled).toBe(true);

    // The successful turn cleared the state ⇒ the next 429 starts fresh at 1.
    expect(record429Hit(tabId).attempt).toBe(1);
    clear429State(tabId);
  });
});
