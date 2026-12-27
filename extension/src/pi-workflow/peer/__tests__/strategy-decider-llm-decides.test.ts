/**
 * SA4E-454 — the regex/text intent gate is GONE: the LLM `decideStrategy`
 * makes 100% of the direct/delegate + agent-role decisions, at EVERY nCtx.
 *
 * Pinned here (user-approved spec):
 *   (a) a project-rules QUESTION (even naming the workspace) must still reach
 *       the decider — and a `direct` reply means 0 subagents;
 *   (b) a team-review request delegates with the specialist role list.
 */
import { describe, it, expect, vi } from 'vitest';
import { shouldAskStrategy, decideStrategy } from '../strategy-decider.js';
import type { LlmProvider } from '../../../mcp/llm-provider.js';

/** The physical-guardrail base (a real session with a non-trivial task). */
const BASE = { isRealSession: true, nCtx: 16384, smallTierThreshold: 16384, alreadyDelegated: false, taskLength: 20 };

/** A minimal provider that records every chat call (the LLM-consulted proof). */
function recordingProvider(reply: string, nCtx: number): LlmProvider & { chat: ReturnType<typeof vi.fn> } {
  const chat = vi.fn(async () => reply);
  return {
    type: 'fake',
    chat,
    chatStream: async function* () {},
    isAvailable: vi.fn(async () => true),
    dispose: vi.fn(),
    getContextWindow: () => nCtx,
  } as unknown as LlmProvider & { chat: ReturnType<typeof vi.fn> };
}

describe('SA4E-454 — the LLM decides direct/delegate for EVERY nCtx', () => {
  it('a project-rules question reaches decideStrategy and stays direct (0 subagents)', async () => {
    const question = 'Bạn có biết yêu cầu 1 file code có độ dài tối đa bao nhiều LOC trong workspace của chúng ta không ?';
    expect(shouldAskStrategy({ ...BASE, nCtx: undefined, task: question })).toBe(true);
    expect(shouldAskStrategy({ ...BASE, nCtx: 131072, task: question })).toBe(true);
    const provider = recordingProvider(
      JSON.stringify({ strategy: 'direct', reason: 'question about project rules', scopes: [], mode: 'blocking', roles: [] }),
      131072,
    );
    const decision = await decideStrategy(provider, question, 'backend/src, extension/src');
    expect(provider.chat).toHaveBeenCalledTimes(1); // the LLM WAS consulted
    expect(decision.strategy).toBe('direct');
    expect(decision.roles).toEqual([]);
  });

  it('a team-review request delegates with the specialist role list', async () => {
    const task = 'phối hợp team review workspace và tìm lỗi nhé';
    expect(shouldAskStrategy({ ...BASE, nCtx: 131072, task })).toBe(true);
    const provider = recordingProvider(
      JSON.stringify({
        strategy: 'delegate',
        reason: 'whole-workspace review with a named team',
        scopes: ['backend/src', 'extension/src', 'e2e/src'],
        mode: 'blocking',
        roles: ['security-agent', 'sa-agent', 'dev-agent', 'qa-agent'],
      }),
      131072,
    );
    const decision = await decideStrategy(provider, task, 'backend/src\nextension/src\ne2e/src');
    expect(provider.chat).toHaveBeenCalledTimes(1);
    expect(decision.strategy).toBe('delegate');
    expect(decision.mode).toBe('blocking');
    expect(decision.scopes).toEqual(['backend/src', 'extension/src', 'e2e/src']);
    expect(decision.roles).toEqual(['security-agent', 'sa-agent', 'dev-agent', 'qa-agent']);
  });
});