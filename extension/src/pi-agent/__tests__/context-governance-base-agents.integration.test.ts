/**
 * SA4E-445 — the budget gate measures the context the host will SEND.
 *
 * Root cause it closes: the gate measured the RAW project-context files while
 * the host sends the base agents files (AGENTS.md / CLAUDE.md family) in their
 * reduced form (compressed + capped). A 7.2K-token AGENTS.md was measured as
 * 7.2K although the host sends ~2K → the 16K coordinator was falsely throttled
 * (UAT 23:00).
 *
 * Contract:
 *  - base agents files  → measured REDUCED (the host caps them on small tier)
 *  - any other context file → measured RAW (SA4E-355 fail-safe stays armed)
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';

const { mocks } = vi.hoisted(() => ({
  mocks: {
    contextFiles: [] as Array<{ path: string; content: string }>,
    createSession: vi.fn(async () => ({
      session: { subscribe: () => () => undefined, prompt: async () => undefined, dispose: () => undefined },
    })),
  },
}));

vi.mock('@earendil-works/pi-coding-agent', () => ({
  getAgentDir: () => '/tmp/pi-gov-base-agents',
  ModelRuntime: {
    create: async () => ({
      setRuntimeApiKey: async () => undefined,
      registerProvider: () => undefined,
      getModel: (_p: string, m: string) => ({ id: m, contextWindow: 16384 }),
      getModels: () => [],
    }),
  },
  SettingsManager: { create: () => ({}) },
  SessionManager: { create: () => ({ getSessionFile: () => undefined }) },
  DefaultResourceLoader: class {},
  createAgentSession: (...a: unknown[]) => mocks.createSession(...a),
  loadProjectContextFiles: () => mocks.contextFiles,
}));

vi.mock('../../pi-workflow/pi-extension-runtime.js', () => ({
  getPiExtensionEntries: vi.fn(() => []),
  getPiExtensionAgentTools: vi.fn(async () => ({ tools: [], loaded: [], skipped: [] })),
}));

vi.mock('../../logger', () => ({
  logger: { trace: vi.fn(), debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

import { logger } from '../../logger';
import { ensureSessionHost, clearSessionHostCache } from '../../pi-workflow/pi-agent-session-host.js';

let id = 0;

/** Creates a host on a 16K window with the given context files. */
async function host16k(files: Array<{ path: string; content: string }>) {
  mocks.contextFiles.length = 0;
  mocks.contextFiles.push(...files);
  return ensureSessionHost({
    tabId: 'tab-1',
    workspaceRoot: `C:/ws/gov-base-agents-${++id}`,
    providerId: 'p',
    configuredModelId: 'qwen',
    role: 'DEV',
    phase: 'implementation',
    nCtxDetected: 16384,
  });
}

function gateDecision(): Record<string, unknown> | undefined {
  const call = (logger.info as ReturnType<typeof vi.fn>).mock.calls.find((c) => c[0] === 'PI_GATE_DECISION');
  return call?.[1] as Record<string, unknown> | undefined;
}

describe('Budget gate view of the project context (SA4E-445)', () => {
  beforeEach(() => {
    clearSessionHostCache();
    vi.clearAllMocks();
  });

  it('measures a huge AGENTS.md in its CAPPED form — no false trip on 16K', async () => {
    // 300K chars ≈ 75K tokens — far beyond a 16K window if measured raw.
    const host = await host16k([{ path: 'C:/ws/AGENTS.md', content: 'a'.repeat(300_000) }]);
    expect(gateDecision()).toMatchObject({ decision: 'ALLOW' });
    expect(mocks.createSession).toHaveBeenCalledTimes(1);
    host.dispose();
  });

  it('measures a huge CLAUDE.md in its CAPPED form — no false trip on 16K', async () => {
    const host = await host16k([{ path: 'C:/ws/CLAUDE.md', content: 'b'.repeat(300_000) }]);
    expect(gateDecision()).toMatchObject({ decision: 'ALLOW' });
    expect(mocks.createSession).toHaveBeenCalledTimes(1);
    host.dispose();
  });

  it('still REJECTs an oversized NON-base context file (SA4E-355 fail-safe)', async () => {
    await expect(host16k([{ path: 'C:/ws/notes.md', content: 'c'.repeat(300_000) }]))
      .rejects.toThrow(/^PI_CONTEXT_BUDGET_EXCEEDED/);
    expect(mocks.createSession).not.toHaveBeenCalled();
  });
});
