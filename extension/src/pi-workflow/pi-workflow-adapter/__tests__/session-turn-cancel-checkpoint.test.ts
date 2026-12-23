/**
 * Zombie-run regression: a Stop pressed while the StrategyDecider runs must
 * NOT let the turn create the host prompt afterwards (live session
 * `13-39-59-386Z`: the cancelled run kept calling tools for 20 minutes).
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
vi.mock('vscode', () => ({}));
vi.mock('../../../debug-logger', () => ({ debugLog: vi.fn(), debugError: vi.fn() }));
const { abortSessionHost, createTurnHost, runStreamLoopTurn } = vi.hoisted(() => ({
  abortSessionHost: vi.fn(async () => true),
  createTurnHost: vi.fn(async () => ({ promptTurn: vi.fn(), setCoordinatorGate: vi.fn(), getEnginePin: () => undefined })),
  runStreamLoopTurn: vi.fn(),
}));
vi.mock('../../session-host/registry.js', () => ({
  evictSessionHost: vi.fn(), abortSessionHost,
  ensureSessionHost: vi.fn(), clearSessionHostCache: vi.fn(),
}));
vi.mock('../../peer/session-gateway-state.js', () => ({
  getProviderContext: () => undefined, learnNCtx: () => undefined,
}));
vi.mock('../adapter-session-turn-host.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../adapter-session-turn-host.js')>();
  return {
    ...actual,
    readTurnProviderConfig: vi.fn(async () => ({ providerId: 'lmstudio', configuredModelId: 'qwen-text' })),
    providerKeyMissing: () => false,
    createTurnHost,
  };
});
vi.mock('../session-turn-stream-loop.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../session-turn-stream-loop.js')>();
  return { ...actual, runStreamLoopTurn };
});
import { runSessionTurn } from '../adapter-session-turn-stream.js';

/** A minimal SessionTurnCtx; `onDecide` runs inside maybeAutoDelegate. */
function makeCtx(onDecide: () => void) {
  return {
    workspaceRoot: '/ws', mcpBridge: {} as never,
    engineLifecycle: { beginTurn: vi.fn(async () => undefined), endTurn: vi.fn(async () => undefined) },
    streamHandler: { setOriginTabId: vi.fn(), emitToken: vi.fn(), emitComplete: vi.fn(), flush: vi.fn() },
    store: { getHistory: () => [], setHistory: vi.fn(), save: vi.fn() },
    contextProbeState: { probeDone: true, detectedWindow: 32768 },
    onEvent: vi.fn(), getDetectedContextWindow: () => 32768,
    detectContextWindowEarly: vi.fn(async () => undefined),
    maybeAutoDelegate: vi.fn(async () => { onDecide(); return undefined; }),
    postToolLiveEvent: vi.fn(), retryTurn: vi.fn(async () => true),
  } as never;
}
/** Turn args bound to `signal`. */
function makeArgs(signal: AbortSignal) {
  return {
    state: { currentPhase: 'implementation' }, chatInput: 'audit LOC', ticketKey: 'CHAT', role: '',
    timeoutMs: 0, turnStreamId: 's1', originTabId: 'tab-old', abortSignal: signal,
  } as never;
}

describe('session turn cancel checkpoints', () => {
  beforeEach(() => { vi.clearAllMocks(); });

  it('Stop during the decider ⇒ the stream loop (the prompt) never starts', async () => {
    const ac = new AbortController();
    const handled = await runSessionTurn(makeCtx(() => ac.abort()), makeArgs(ac.signal));
    expect(handled).toBe(true); // claimed — the legacy fallback must not run either
    expect(runStreamLoopTurn).not.toHaveBeenCalled();
  });

  it('already-cancelled turn ⇒ no host is created', async () => {
    const ac = new AbortController();
    ac.abort();
    const handled = await runSessionTurn(makeCtx(() => {}), makeArgs(ac.signal));
    expect(handled).toBe(true);
    expect(createTurnHost).not.toHaveBeenCalled();
  });

  it('Stop while the loop runs ⇒ the tab host is aborted', async () => {
    const ac = new AbortController();
    runStreamLoopTurn.mockImplementationOnce(async () => {
      ac.abort();
      await new Promise((r) => setTimeout(r, 0));
      return { kind: 'done', res: { text: '', toolCalls: [] }, sawToken: false, finalStreamId: 's1', continuationPrompts: [], loopKinds: ['initial'] };
    });
    await runSessionTurn(makeCtx(() => {}), makeArgs(ac.signal));
    expect(abortSessionHost).toHaveBeenCalledWith('/ws', 'tab-old');
  });
});
