/**
 * SA4E-445 regression (UAT 01:32, tab bde39eaf): the decider asked a
 * reasoning model for max_tokens=200; reasoning consumed the budget, the JSON
 * came back truncated and the decider failed open to DIRECT (no workers).
 */
import { describe, it, expect, vi } from 'vitest';
import { decideStrategy } from '../strategy-decider.js';
import { REASONING_HEADROOM_TOKENS, withReasoningHeadroom } from '../llm-output-budget.js';
import type { LlmProvider } from '../../../mcp/llm-provider';

const DECISION =
  '{"strategy":"delegate","reason":"broad review","scopes":["backend/src","extension/src"],' +
  '"mode":"blocking","roles":["security-agent","sa-agent","dev-agent","qa-agent"]}';

/** Fake reasoning model: ~170 tokens of hidden reasoning come out of max_tokens first. */
function reasoningProvider(): LlmProvider & { chat: ReturnType<typeof vi.fn> } {
  const chat = vi.fn(async (_m: unknown, opts?: { maxTokens?: number }) => {
    const answerTokens = (opts?.maxTokens ?? 0) - 170;
    return DECISION.slice(0, Math.max(0, answerTokens * 4)); // ~4 chars/token
  });
  return { isAvailable: vi.fn(async () => true), chat } as unknown as LlmProvider & { chat: typeof chat };
}

describe('SA4E-445 strategy decider output budget', () => {
  it('reserves reasoning headroom so the decision JSON is not truncated', async () => {
    const provider = reasoningProvider();
    const d = await decideStrategy(provider, 'phối hợp team review project để tìm lỗi nhé', 'backend/src, extension/src');
    expect(provider.chat.mock.calls[0][1].maxTokens).toBe(withReasoningHeadroom(200));
    expect(d.strategy).toBe('delegate');
    expect(d.roles).toEqual(['security-agent', 'sa-agent', 'dev-agent', 'qa-agent']);
  });

  it('withReasoningHeadroom adds the fixed headroom to the answer budget', () => {
    expect(withReasoningHeadroom(200)).toBe(200 + REASONING_HEADROOM_TOKENS);
    expect(withReasoningHeadroom(0)).toBe(1 + REASONING_HEADROOM_TOKENS);
  });
});
