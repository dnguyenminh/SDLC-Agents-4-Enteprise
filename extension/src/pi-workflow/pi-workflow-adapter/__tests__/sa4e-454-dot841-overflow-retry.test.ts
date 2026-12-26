/**
 * SA4E-454 dot 8.4.1 — Muc 5a (overflow self-heal keeps the delegation summary).
 *
 * LIVE EVIDENCE (dogfood 2026-12-16 11:40, `01a27d26` → `01a27d2a`): the
 * coordinator turn (already auto-delegated, coordinator gate LOCKED) died with
 * `400 exceed_context_size_error (18.542 > 17.664)`. The retry turn:
 *   - re-ran `maybeAutoDelegate` → the tab was already in `autoDelegatedTabs`
 *     ⇒ `undefined` ⇒ the effective prompt lost the 7.759-char worker summary
 *     and carried ONLY the 45-char original request;
 *   - never re-locked `setCoordinatorGate(true)` ⇒ the model called
 *     `get_workspace_info` + `peer_list` again and died `stop=length`.
 * The retry must carry the PRESERVED summary and re-lock the gate.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const AUTO_SUMMARY = '[AUTO-DELEGATION] 3 workers dispatched: dev → backend/src, qa → e2e, review → extension/src … (7.759 chars of real findings)';

const { mocks } = vi.hoisted(() => {
  const mocks = {
    readProviderTurnConfig: vi.fn(),
    ensureSessionHost: vi.fn(),
    evictSessionHost: vi.fn(),
    maybeAutoDelegate: vi.fn(),
  };
  return { mocks };
});

vi.mock('../../pi-provider-config-bridge.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../pi-provider-config-bridge.js')>();
  return { ...actual, readProviderTurnConfig: (...args: unknown[]) => mocks.readProviderTurnConfig(...args) };
});

vi.mock('../../session-host/registry.js', () => ({
  ensureSessionHost: (...args: unknown[]) => mocks.ensureSessionHost(...args),
  evictSessionHost: (...args: unknown[]) => mocks.evictSessionHost(...args),
  clearSessionHostCache: vi.fn(),
}));

vi.mock('../../pi-agent-session-host.js', () => ({
  ensureSessionHost: (...args: unknown[]) => mocks.ensureSessionHost(...args),
  evictSessionHost: (...args: unknown[]) => mocks.evictSessionHost(...args),
  clearSessionHostCache: vi.fn(),
}));

vi.mock('../adapter-auto-delegate.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../adapter-auto-delegate.js')>();
  return { ...actual, maybeAutoDelegate: (...args: unknown[]) => mocks.maybeAutoDelegate(...args) };
});

vi.mock('vscode', () => ({}));
vi.mock('../../../debug-logger', () => ({ debugLog: vi.fn(), debugError: vi.fn() }));

import { AdapterLegacyTurns } from '../adapter-legacy-turns.js';
import { TurnAbortRegistry } from '../adapter-turn-abort.js';

const OVERFLOW_ERR = new Error(
  '400 exceed_context_size_error: This model\'s maximum context length is 17664 tokens. However, your request consumed 18542 tokens',
);

function makeAdapter() {
  const adapter = Object.create(AdapterLegacyTurns.prototype) as Record<string, unknown>;
  adapter.turnAbort = new TurnAbortRegistry(); // SA4E-454: harness bypasses the ctor, seed the abort scope
  adapter.onEvent = vi.fn();
  adapter.workspaceRoot = '/ws';
  adapter.secrets = undefined;
  adapter.llmProvider = undefined;
  adapter.contextProbeState = { probeDone: false, detectedWindow: undefined };
  adapter.mcpBridge = {};
  adapter.autoDelegatedTabs = new Set<string>();
  const handler: Record<string, unknown> = {
    forTab: () => handler, // per-turn view (StreamHandler.forTab) — the fake is its own view
    emitToken: vi.fn(), emitThinking: vi.fn(), emitComplete: vi.fn(), emitError: vi.fn(),
    setOriginTabId: vi.fn(), getOriginTabId: vi.fn(() => 'tab-coord'),
  };
  adapter.streamHandler = handler;
  adapter.store = { activeTab: 'tab-coord', getHistory: () => [], setHistory: vi.fn(), save: vi.fn() };
  return adapter;
}

function turnArgs() {
  return [
    { currentPhase: 'implementation' } as never,
    'fix the F-03 golden bug', // the short ORIGINAL request (the retry must NOT collapse to this)
    'SA4E-454', 'dev-agent', 0, 'stream-841', 'tab-coord',
  ] as const;
}

/** The first host (overflow) + the RETRY host (booted after n_ctx 17664 was learned). */
function makeHosts(): { firstHost: Record<string, ReturnType<typeof vi.fn>>; retryHost: Record<string, ReturnType<typeof vi.fn>> } {
  const firstHost = { setCoordinatorGate: vi.fn(), promptTurn: vi.fn().mockRejectedValue(OVERFLOW_ERR) };
  const retryHost = {
    setCoordinatorGate: vi.fn(),
    promptTurn: vi.fn().mockResolvedValue({ text: 'synthesized report', toolCalls: [] }),
  };
  mocks.ensureSessionHost.mockImplementation(async (opts: { nCtxDetected?: number }) =>
    opts.nCtxDetected === 17664 ? retryHost : firstHost);
  return { firstHost, retryHost };
}

describe('SA4E-454 dot 8.4.1 — overflow retry preserves [AUTO-DELEGATION] + re-locks the gate', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.readProviderTurnConfig.mockReturnValue({
      providerId: 'lmstudio', baseUrl: 'http://127.0.0.1:1234/v1',
      configuredModelId: 'qwen-text', fallbackModelIds: [],
    });
  });

  it('an explicit overflow retry keeps the summary in the prompt and re-locks setCoordinatorGate(true)', async () => {
    const spy = vi.spyOn(console, 'log').mockImplementation(() => {});
    const { retryHost } = makeHosts();
    mocks.maybeAutoDelegate.mockResolvedValue(AUTO_SUMMARY); // must NOT be called

    const adapter = makeAdapter();
    adapter.contextProbeState = { probeDone: true, detectedWindow: 17664 }; // the retry host is selected by nCtxDetected
    const handled = await (adapter as unknown as { trySessionTurn: (...a: unknown[]) => Promise<boolean> })
      .trySessionTurn(...turnArgs(), true, { autoDelegation: AUTO_SUMMARY });

    expect(handled).toBe(true);
    // SA4E-445: NO pre-turn auto-delegation hijacking — the retry REUSED the
    // explicitly preserved summary without re-running the decider.
    expect(mocks.maybeAutoDelegate).toHaveBeenCalledTimes(0);
    // the retry host received the FULL effective prompt (original + summary).
    expect(retryHost.promptTurn).toHaveBeenCalledTimes(1);
    const retryPrompt = String(retryHost.promptTurn.mock.calls[0][0]);
    expect(retryPrompt).toContain('fix the F-03 golden bug');
    expect(retryPrompt).toContain(AUTO_SUMMARY);
    // the coordinator gate was RE-LOCKED on the retry host.
    expect(retryHost.setCoordinatorGate).toHaveBeenCalledWith(true);
    spy.mockRestore();
  });
});