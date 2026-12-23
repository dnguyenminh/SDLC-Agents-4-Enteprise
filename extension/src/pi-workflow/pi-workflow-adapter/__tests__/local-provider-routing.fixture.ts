/**
 * SA4E-369 — shared fixture for the local-provider routing tests
 * (local-provider-routing.test.ts + local-provider-routing.debug-scratch.test.ts):
 * turn-config + session-host mocks, bare adapter builder, typed turn runner.
 */
import { vi } from 'vitest';
import { AdapterLegacyTurns } from '../adapter-legacy-turns.js';
import { TurnAbortRegistry } from '../adapter-turn-abort.js';

const { routingMocks } = vi.hoisted(() => {
  const routingMocks = {
    readProviderTurnConfig: vi.fn(),
    ensureSessionHost: vi.fn(),
  };
  return { routingMocks };
});

export { routingMocks };

// Partial bridge mock: keep the REAL providerRequiresApiKey etc., override
// ONLY the settings read (the turn-config source of truth).
vi.mock('../../pi-provider-config-bridge.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../pi-provider-config-bridge.js')>();
  return {
    ...actual,
    readProviderTurnConfig: (...args: unknown[]) => routingMocks.readProviderTurnConfig(...args),
  };
});

vi.mock('../../pi-agent-session-host.js', () => ({
  ensureSessionHost: (...args: unknown[]) => routingMocks.ensureSessionHost(...args),
  evictSessionHost: vi.fn(),
  clearSessionHostCache: vi.fn(),
}));

vi.mock('vscode', () => ({}));

/** StreamHandler fake: pins/reads the stream origin tab (SA4E-391). */
function fakeStreamHandler() {
  const handler = {
    forTab: (_tabId: string) => handler, // per-turn view (StreamHandler.forTab) — the fake is its own view
    emitToken: vi.fn(),
    emitThinking: vi.fn(),
    emitComplete: vi.fn(),
    emitError: vi.fn(),
    // SA4E-391 cross-tab routing: the turn pins/reads the stream origin tab.
    setOriginTabId: vi.fn(),
    getOriginTabId: vi.fn(() => 'tab-uat'),
  };
  return handler;
}

/** Store fake: single UAT tab, no history. */
function fakeStore() {
  return {
    activeTab: 'tab-uat',
    getHistory: () => [],
    setHistory: vi.fn(),
    save: vi.fn(),
  };
}

/**
 * Builds a bare adapter WITHOUT the real constructor (which spins MCP/skeleton
 * side effects irrelevant here). trySessionTurn only touches the stubbed
 * fields below; detectContextWindowEarly/getDetectedContextWindow are real
 * prototype methods driven by llmProvider (undefined → instant no-probe).
 */
export function makeAdapter() {
  const onEvent = vi.fn();
  const adapter = Object.create(AdapterLegacyTurns.prototype) as Record<string, unknown>;
  adapter.turnAbort = new TurnAbortRegistry(); // SA4E-454: harness bypasses the ctor, seed the abort scope
  adapter.onEvent = onEvent;
  adapter.workspaceRoot = '/ws';
  adapter.secrets = undefined;
  adapter.llmProvider = undefined;
  adapter.contextProbeState = { probeDone: false };
  adapter.mcpBridge = {};
  adapter.streamHandler = fakeStreamHandler();
  adapter.store = fakeStore();
  return adapter;
}

export function turnArgs() {
  return [
    { currentPhase: undefined } as never, // state
    'call peer_list and show me the peers', // chatInput
    'TICKET', // ticketKey
    'sm-agent', // role
    0, // timeoutMs (no wall-clock backstop)
    'stream-1', // turnStreamId
    'tab-uat', // originTabId (SA4E-391 pinned)
  ] as const;
}

/** Adapter with a secrets-backed credential resolver stub (keyed cloud path). */
export function makeKeyedAdapter() {
  const adapter = makeAdapter();
  (adapter as unknown as { secrets: unknown }).secrets = {
    get: vi.fn(async () => 'sk-ant'),
    store: vi.fn(),
    delete: vi.fn(),
  } as never;
  return adapter;
}

/** Runs one session turn against the bare adapter (typed view). */
export function tryTurn(adapter: unknown): Promise<boolean> {
  return (adapter as unknown as {
    trySessionTurn: (...a: unknown[]) => Promise<boolean>;
  }).trySessionTurn(...turnArgs());
}
