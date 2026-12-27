/**
 * SA4E-445 v2.1 — strategy-decider tests.
 *
 * Verifies the physical guardrails (shouldAskStrategy) and the LLM JSON
 * parsing (decideStrategy) — the two pieces that replace the old
 * isTaskTooBig heuristic.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  shouldAskStrategy,
  decideStrategy,
  type StrategyDecision,
} from '../strategy-decider.js';
import type { LlmProvider, LlmMessage } from '../../../mcp/llm-provider.js';

function fakeProvider(reply: string, opts: { available?: boolean; error?: Error } = {}): LlmProvider {
  return {
    type: 'fake',
    chat: vi.fn(async () => reply),
    chatStream: async function* () {},
    isAvailable: vi.fn(async () => opts.available ?? true),
    dispose: vi.fn(),
    getContextWindow: () => 16384,
  };
}

describe('shouldAskStrategy — physical guardrails', () => {
  const base = {
    isRealSession: true,
    nCtx: 16384,
    smallTierThreshold: 16384,
    alreadyDelegated: false,
    taskLength: 20,
  };
  it('returns true for a small-tier real session with a non-trivial task', () => {
    expect(shouldAskStrategy(base)).toBe(true);
  });
  it('returns false for a non-real session', () => {
    expect(shouldAskStrategy({ ...base, isRealSession: false })).toBe(false);
  });
  // SA4E-454: the regex intent gate is GONE — the LLM decides at EVERY nCtx.
  it('returns true when nCtx is undefined (the LLM decides at every window)', () => {
    expect(shouldAskStrategy({ ...base, nCtx: undefined })).toBe(true);
  });
  it('returns true when nCtx exceeds the small-tier threshold (no regex gate)', () => {
    expect(shouldAskStrategy({ ...base, nCtx: 32768 })).toBe(true);
  });
  it('returns false when the tab already delegated this turn', () => {
    expect(shouldAskStrategy({ ...base, alreadyDelegated: true })).toBe(false);
  });
  it('returns false for a tiny task (< 5 chars)', () => {
    expect(shouldAskStrategy({ ...base, taskLength: 3 })).toBe(false);
  });
});

describe('decideStrategy — LLM JSON parsing', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('parses a clean delegate decision with 2 scopes', async () => {
    const provider = fakeProvider(JSON.stringify({
      strategy: 'delegate',
      reason: 'multi-area review',
      scopes: ['backend/src', 'extension/src'],
      mode: 'blocking',
      roles: ['security-agent', 'sa-agent', 'dev-agent', 'qa-agent'],
    }));
    const d = await decideStrategy(provider, 'review the whole project', 'backend/src, extension/src');
    expect(d.strategy).toBe('delegate');
    expect(d.scopes).toEqual(['backend/src', 'extension/src']);
    expect(d.reason).toBe('multi-area review');
    expect(d.mode).toBe('blocking');
    expect(d.roles).toEqual(['security-agent', 'sa-agent', 'dev-agent', 'qa-agent']);
  });

  it('defaults mode to blocking when the LLM omits it', async () => {
    const provider = fakeProvider(JSON.stringify({
      strategy: 'delegate',
      reason: 'r',
      scopes: ['backend/src'],
      roles: ['dev-agent'],
    }));
    const d = await decideStrategy(provider, 'review backend', 'backend/src');
    expect(d.mode).toBe('blocking');
    expect(d.roles).toEqual(['dev-agent']);
  });

  it('parses async mode when the LLM picks it', async () => {
    const provider = fakeProvider(JSON.stringify({
      strategy: 'delegate',
      reason: 'main has a slice',
      scopes: ['backend/src/admin', 'extension/src/chat-panel'],
      mode: 'async',
      roles: ['dev-agent', 'qa-agent'],
    }));
    const d = await decideStrategy(provider, 'task', 'x');
    expect(d.mode).toBe('async');
    expect(d.roles).toEqual(['dev-agent', 'qa-agent']);
  });

  it('downgrades delegate-without-roles to direct (the old bug)', async () => {
    const provider = fakeProvider(JSON.stringify({
      strategy: 'delegate',
      reason: 'no roles named',
      scopes: ['backend/src'],
      mode: 'blocking',
      roles: [],
    }));
    const d = await decideStrategy(provider, 'task', 'x');
    expect(d.strategy).toBe('direct');
    expect(d.reason).toBe('delegate without scopes/roles');
  });

  it('filters out unknown roles (keeps only real personas)', async () => {
    const provider = fakeProvider(JSON.stringify({
      strategy: 'delegate',
      reason: 'r',
      scopes: ['backend/src'],
      mode: 'blocking',
      roles: ['security-agent', 'hacker-agent', 'dev-agent'],
    }));
    const d = await decideStrategy(provider, 'task', 'x');
    expect(d.strategy).toBe('delegate');
    expect(d.roles).toEqual(['security-agent', 'dev-agent']);
  });

  it('parses a direct decision for a greeting', async () => {
    const provider = fakeProvider(JSON.stringify({
      strategy: 'direct',
      reason: 'greeting',
      scopes: [],
    }));
    const d = await decideStrategy(provider, 'Hi', 'backend/src, extension/src');
    expect(d.strategy).toBe('direct');
    expect(d.scopes).toEqual([]);
  });

  it('parses JSON wrapped in a code fence', async () => {
    const provider = fakeProvider(
      '```json\n{"strategy":"delegate","reason":"r","scopes":["backend/src/admin"],"mode":"blocking","roles":["security-agent"]}\n```',
    );
    const d = await decideStrategy(provider, 'audit the admin backend', 'backend/src');
    expect(d.strategy).toBe('delegate');
    expect(d.scopes).toEqual(['backend/src/admin']);
    expect(d.roles).toEqual(['security-agent']);
  });

  it('caps scopes at 4 (model may return more)', async () => {
    const provider = fakeProvider(JSON.stringify({
      strategy: 'delegate',
      reason: 'big',
      scopes: ['a', 'b', 'c', 'd', 'e', 'f'],
      mode: 'blocking',
      roles: ['dev-agent'],
    }));
    const d = await decideStrategy(provider, 'task', 'x');
    expect(d.scopes).toEqual(['a', 'b', 'c', 'd']);
    expect(d.roles).toEqual(['dev-agent']);
  });

  it('downgrades delegate-without-scopes to direct (the old bug)', async () => {
    const provider = fakeProvider(JSON.stringify({
      strategy: 'delegate',
      reason: 'no scopes named',
      scopes: [],
      mode: 'blocking',
      roles: ['dev-agent'],
    }));
    const d = await decideStrategy(provider, 'task', 'x');
    expect(d.strategy).toBe('direct');
    expect(d.reason).toBe('delegate without scopes/roles');
  });

  it('fails open to direct on unparseable reply', async () => {
    const provider = fakeProvider('I think direct is best.');
    const d = await decideStrategy(provider, 'task', 'x');
    expect(d.strategy).toBe('direct');
    expect(d.reason).toBe('fail-open');
  });

  it('fails open to direct when the provider is unavailable', async () => {
    const provider = fakeProvider('unused', { available: false });
    const d = await decideStrategy(provider, 'task', 'x');
    expect(d.strategy).toBe('direct');
  });

  it('fails open to direct when the provider throws', async () => {
    const provider: LlmProvider = {
      type: 'fake',
      chat: vi.fn(async () => { throw new Error('boom'); }),
      chatStream: async function* () {},
      isAvailable: vi.fn(async () => true),
      dispose: vi.fn(),
      getContextWindow: () => 16384,
    };
    const d = await decideStrategy(provider, 'task', 'x');
    expect(d.strategy).toBe('direct');
  });

  it('sends the system+user messages with the task and workspace shape', async () => {
    const chatMock = vi.fn(async () => JSON.stringify({ strategy: 'direct', reason: 'r', scopes: [], mode: 'blocking', roles: [] }));
    const provider: LlmProvider = {
      type: 'fake',
      chat: chatMock,
      chatStream: async function* () {},
      isAvailable: vi.fn(async () => true),
      dispose: vi.fn(),
      getContextWindow: () => 16384,
    };
    await decideStrategy(provider, 'review the build', 'backend/src, extension/src');
    expect(chatMock).toHaveBeenCalledTimes(1);
    const msgs = chatMock.mock.calls[0]![0] as LlmMessage[];
    expect(msgs[0]!.role).toBe('system');
    expect(msgs[1]!.role).toBe('user');
    expect(msgs[1]!.content).toContain('review the build');
    expect(msgs[1]!.content).toContain('backend/src, extension/src');
  });
});

describe('B2 — role <-> scope matching rule + zod parsing', () => {
  it('system prompt tells the model to match roles to scopes (no design roles on test folders)', async () => {
    const provider = fakeProvider('{"strategy":"direct","reason":"x","scopes":[],"mode":"blocking","roles":[]}');
    await decideStrategy(provider, 'review the whole project for bugs', 'backend/src\ne2e/src');
    const messages = (provider.chat as unknown as { mock: { calls: [LlmMessage[]][] } }).mock.calls[0]![0];
    const system = messages.find((m) => m.role === 'system')!.content as string;
    expect(system).toContain('Match roles to scopes');
    expect(system).toContain('tests/e2e/features -> qa-agent');
    expect(system).toContain('Never put design/business roles on test folders');
  });

  it('zod: rejects an unknown strategy value and non-object replies (fail-open to direct)', async () => {
    const bad = await decideStrategy(fakeProvider('{"strategy":"maybe"}'), 'review the whole project', 'x');
    expect(bad.strategy).toBe('direct');
    const arr = await decideStrategy(fakeProvider('[1,2]'), 'review the whole project', 'x');
    expect(arr.strategy).toBe('direct');
  });

  it('zod: lenient on optional fields; drops unknown roles, caps at 4', async () => {
    const reply = '```json\n{"strategy":"delegate","reason":5,"scopes":["a/src",3,"b/src"],"mode":"weird","roles":["qa-agent","nope","dev-agent","sa-agent","ba-agent","ui-agent"]}\n```';
    const d = await decideStrategy(fakeProvider(reply), 'review the whole project', 'x');
    expect(d.strategy).toBe('delegate');
    expect(d.scopes).toEqual(['a/src', 'b/src']);
    expect(d.mode).toBe('blocking');
    expect(d.roles).toEqual(['qa-agent', 'dev-agent', 'sa-agent', 'ba-agent']);
    expect(d.reason).toBe('');
  });
});
