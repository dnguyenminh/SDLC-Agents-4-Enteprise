/**
 * SA4E-445 VÒNG 6 — TRỤ CỘT 3 (BẢN VÁ BỔ SUNG #2) — the NO-OP fix.
 *
 * THE DEFECT: the slim prompt + the `project_context` cap were guarded by
 * `!opts.phase`, but the LIVE chat path ALWAYS carries a phase
 * (`chatStateFor` sets `currentPhase: 'requirements'` and the adapter passes
 * `phase: state.currentPhase`) ⇒ the guard was ALWAYS false ⇒ pillar 3 was a
 * NO-OP in production (the live static sections stayed 26.778 chars).
 *
 * THE FIX (an EXPLICIT, additive flag): `state.phaseScoped` is set ONLY by the
 * TICKET path (`invoke(ticketKey, phase, …)` with a non-empty phase) and flows
 * into the host options. The plain-chat path never sets it ⇒ the chat
 * coordinator gets the slim prompt + the capped project context; the ticket
 * path keeps the FULL prompt + the FULL project context.
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach, vi } from 'vitest';
import { createModels } from '@earendil-works/pi-ai';
import { fauxProvider } from '@earendil-works/pi-ai/providers/faux';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { resolvePromptParts } from '../session-host/create-host-context.js';
import { buildSmallTierCoordinatorPrompt, isSmallTierCoordinator } from '../peer/small-tier-coordinator-prompt.js';
import { turnHostOptions } from '../pi-workflow-adapter/adapter-session-turn-host.js';
import { PiWorkflowAdapter } from '../pi-workflow-adapter.js';
import type { PipelineState } from '../types/pi-workflow-state.js';
import type { SessionTurnCtx } from '../pi-workflow-adapter/adapter-session-turn-types.js';
import type { SessionHostOptions } from '../session-host/types.js';
import type { ChatExtToWebviewMessage } from '../../chat-panel/message-protocol';

const N_CTX_16K = 16384;
let WS = '';

const { mockConfigValues, mocks } = vi.hoisted(() => {
  const promptTurn = vi.fn(async () => ({ text: 'ok', toolCalls: [], sessionFile: '/s.jsonl' }));
  return {
    mockConfigValues: {} as Record<string, unknown>,
    mocks: {
      promptTurn,
      detectContextWindow: vi.fn(async () => N_CTX_16K),
      ensureSessionHost: vi.fn(async () => ({
        promptTurn, getSessionFile: () => '/s.jsonl', dispose: vi.fn(),
      })),
    },
  };
});

vi.mock('vscode', () => ({
  workspace: {
    getConfiguration: vi.fn(() => ({
      get: (k: string, d: unknown) => (k in mockConfigValues ? mockConfigValues[k] : d),
    })),
  },
  window: { createOutputChannel: () => ({ appendLine: vi.fn(), dispose: vi.fn() }) },
}));

vi.mock('../pi-agent-session-host.js', () => ({
  ensureSessionHost: (...a: unknown[]) =>
    (mocks.ensureSessionHost as (...a: unknown[]) => Promise<unknown>)(...a),
  clearSessionHostCache: () => undefined,
}));

/** A hermetic workspace (the prompt tests never touch the real repo). */
beforeAll(() => {
  WS = fs.mkdtempSync(path.join(os.tmpdir(), 'sa4e-445-pillar3-a4-'));
});

afterAll(() => {
  try { fs.rmSync(WS, { recursive: true, force: true }); } catch { /* best-effort */ }
});

/** The host options of ONE chat host (the LIVE chat options — no phaseScoped). */
function chatOpts(extra: Partial<SessionHostOptions> = {}): SessionHostOptions {
  return { workspaceRoot: WS, providerId: 'lmstudio', nCtxDetected: N_CTX_16K, role: 'sm-agent', phase: 'requirements', ...extra };
}

/** The pipeline state of ONE ticket host (EXPLICIT phase) / ONE chat host. */
function stateOf(phaseScoped: boolean): PipelineState {
  return { ticketKey: 'SA4E-445', threadId: 't1', currentPhase: 'requirements', phaseScoped };
}

/** The minimal session-turn context of `turnHostOptions`. */
function turnCtx(): SessionTurnCtx {
  return {
    workspaceRoot: WS, getDetectedContextWindow: () => N_CTX_16K, mcpBridge: {} as never,
    streamHandler: {} as never, store: {} as never, contextProbeState: {} as never,
    onEvent: () => undefined, detectContextWindowEarly: async () => undefined,
    maybeAutoDelegate: async () => undefined, postToolUserEvent: () => undefined,
    postToolLiveEvent: () => undefined, retryTurn: async () => false,
  } as unknown as SessionTurnCtx;
}

describe('SA4E-445 Vòng 6 — Trụ cột 3 — bản vá #2: the chat DEFAULT phase is NOT phase-scoped', () => {
  it('(a) the LIVE chat path (phase: requirements, no phaseScoped) gets the SLIM prompt', async () => {
    const parts = await resolvePromptParts(chatOpts(), {});
    expect(parts.workspacePrompt).toBe(buildSmallTierCoordinatorPrompt(WS, 'sm-agent'));
    expect(parts.tierPersona).toBeUndefined();
  });

  it('(b) the TICKET path (phaseScoped: true) keeps the FULL prompt', async () => {
    const parts = await resolvePromptParts(chatOpts({ phaseScoped: true }), {});
    expect(parts.workspacePrompt).not.toBe(buildSmallTierCoordinatorPrompt(WS, 'sm-agent'));
    expect(parts.workspacePrompt).toContain('Workspace root:');
  });

  it('(c) turnHostOptions carries the EXPLICIT flag (and not the chat default)', () => {
    const cfg = { providerId: 'lmstudio' };
    const ticket = turnHostOptions(turnCtx(), cfg, stateOf(true), 'sm-agent', 'TAB-1');
    const chat = turnHostOptions(turnCtx(), cfg, stateOf(false), 'sm-agent', 'TAB-1');
    expect(ticket.phaseScoped).toBe(true);
    expect(chat.phaseScoped).toBe(false);
    expect(ticket.phase).toBe('requirements');
  });

  it('(e) the guard: the chat DEFAULT phase is NOT phase-scoped (the no-op fix)', () => {
    expect(isSmallTierCoordinator({ role: 'sm-agent', phase: 'requirements' }, true)).toBe(true);
    expect(isSmallTierCoordinator({ role: 'sm-agent', phaseScoped: true }, true)).toBe(false);
    expect(isSmallTierCoordinator({ role: 'sm-agent', phase: 'requirements', phaseScoped: true }, true)).toBe(false);
  });

  it('(f) the peer worker is NEVER slim (the chat default phase changes nothing)', async () => {
    const opts = chatOpts({ role: 'qa-agent', isPeerWorker: true, readOnly: true });
    const parts = await resolvePromptParts(opts, {});
    expect(parts.workspacePrompt).not.toBe(buildSmallTierCoordinatorPrompt(WS, 'qa-agent'));
    expect(parts.workspacePrompt).not.toContain('[GROUNDING]');
  });

  it('(g) dot 8.7.1: 32K (chat default phase) uses the COMPACT prompt; 64K stays FULL', async () => {
    // SA4E-454 dot 8.7.1 Muc 2: the 16,384 cliff is GONE — the compact prompt is
    // continuous up to usable <= 28_500; the chat DEFAULT phase changes nothing.
    const compact = await resolvePromptParts(chatOpts({ nCtxDetected: 32768 }), {});
    expect(compact.workspacePrompt).toBe(buildSmallTierCoordinatorPrompt(WS, 'sm-agent'));
    const big = await resolvePromptParts(chatOpts({ nCtxDetected: 65536 }), {});
    expect(big.workspacePrompt).not.toBe(buildSmallTierCoordinatorPrompt(WS, 'sm-agent'));
  });
});

describe('SA4E-445 Vòng 6 — Trụ cột 3 — bản vá #2: the REAL adapter routes the flag', () => {
  let models: ReturnType<typeof createModels>;
  let adapter: PiWorkflowAdapter | undefined;

  beforeEach(() => {
    mockConfigValues.llmProvider = 'anthropic';
    mockConfigValues.llmModel = '';
    mocks.ensureSessionHost.mockClear();
    models = createModels();
    models.setProvider(fauxProvider().provider);
  });

  afterEach(() => {
    adapter?.dispose();
    adapter = undefined;
    models.deleteProvider('faux');
  });

  it('(d) invoke(ticket, phase) is phase-scoped; invokeChat is NOT', async () => {
    adapter = new PiWorkflowAdapter({
      mcpManager: { status: 'running' } as never,
      workspaceRoot: WS,
      onEvent: (() => undefined) as (msg: ChatExtToWebviewMessage) => void,
      models,
      secrets: { get: async () => 'sk-x' } as never,
    });
    await adapter.invoke('SA4E-445', 'requirements', 'x');
    await adapter.invokeChat('hi');
    const calls = mocks.ensureSessionHost.mock.calls;
    const ticketOpts = calls[0][0] as SessionHostOptions;
    const chatOptsSeen = calls[calls.length - 1][0] as SessionHostOptions;
    expect(ticketOpts.phaseScoped).toBe(true);
    expect(chatOptsSeen.phaseScoped).not.toBe(true);
  });
});
