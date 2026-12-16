/**
 * DEFECT-CHAT16K-08 Layers 1 (split out of chat16k-max-tokens-and-length.test.ts
 * — the repo size gate keeps every test function <= 20 logical SLOC):
 *  - stale assistant `usage` makes pi-ai clamp max_tokens to 1 BEFORE eviction;
 *  - `applySessionContextEviction` resets it on a shallow clone (never mutating
 *    the original transcript) so the recomputed estimate stays under the cap.
 */
import { describe, it, expect } from 'vitest';
import type { Message } from '@earendil-works/pi-ai';
import { estimateContextTokens } from '@earendil-works/pi-ai/utils/estimate';
import { clampMaxTokensToContext } from '@earendil-works/pi-ai/api/simple-options';
import { resolveContextBudget } from '../../../pi-agent/context-budget-resolver.js';
import { applySessionContextEviction, resolveEffectiveHistoryBudget, SMALL_TIER_HISTORY_BUDGET_CAP } from '../session-eviction-hook.js';

const usage = (total: number, input: number, output: number) =>
  ({ input, output, cacheRead: 0, cacheWrite: 0, totalTokens: total, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } });

/** The STALE conversation: 12.651 total tokens already accounted (the 16K clamp killer). */
function staleConversation(): { messages: Message[]; staleAssistant: Message } {
  const staleAssistant = {
    role: 'assistant', content: [{ type: 'toolCall', id: 'tc-1', name: 'search_symbols', arguments: { query: 'routes' } }],
    api: 'openai-completions', provider: 'lmstudio', model: 'qwen-text', stopReason: 'toolUse', timestamp: 1000,
    usage: usage(12651, 12000, 651),
  } as unknown as Message;
  const messages: Message[] = [
    { role: 'system', content: 'System prompt '.repeat(800), timestamp: 1 } as Message,
    { role: 'user', content: 'Inspect routes', timestamp: 10 } as Message,
    staleAssistant,
    { role: 'toolResult', toolCallId: 'tc-1', toolName: 'search_symbols', content: [{ type: 'text', text: 'x'.repeat(12000) }], isError: false, timestamp: 1100 } as Message,
    { role: 'assistant', content: [{ type: 'text', text: 'Reviewed.' }], stopReason: 'stop', timestamp: 1200, usage: usage(12651, 12100, 551) } as unknown as Message,
    { role: 'user', content: 'Now check handler', timestamp: 1300 } as Message,
  ];
  return { messages, staleAssistant };
}

/** Two historical thinking blocks + answers — the strip test's raw transcript. */
function thinkingConversation(): Message[] {
  return [
    { role: 'system', content: 'System prompt' } as Message,
    { role: 'user', content: 'First query' } as Message,
    {
      role: 'assistant',
      content: [
        { type: 'thinking', thinking: 'Very long historical thinking block '.repeat(200) },
        { type: 'toolCall', id: 'tc-old-1', name: 'search_symbols', arguments: { q: 'status' } },
      ],
      usage: { totalTokens: 1500, input: 1400, output: 100 },
    } as unknown as Message,
    { role: 'toolResult', toolCallId: 'tc-old-1', content: [{ type: 'text', text: 'result' }] } as unknown as Message,
    {
      role: 'assistant',
      content: [
        { type: 'thinking', thinking: 'Another long historical thinking block '.repeat(200) },
        { type: 'text', text: 'Here is the answer.' },
      ],
      usage: { totalTokens: 2000, input: 1900, output: 100 },
    } as unknown as Message,
    { role: 'user', content: 'Second query' } as Message,
  ];
}

describe('DEFECT-CHAT16K-08 — Prevent pi-ai max_tokens=1 clamp on 16K', () => {
  it('Layer 1: resets stale assistant usage on a shallow clone; clampMaxTokensToContext recovers >> 1', () => {
    const { messages, staleAssistant } = staleConversation();
    const model16k = { contextWindow: 16384, maxTokens: 4096 } as never;
    // Before the fix: the stale usage (12.651) makes pi-ai clamp max_tokens to 1!
    expect(estimateContextTokens({ messages } as never).tokens).toBeGreaterThanOrEqual(12288);
    expect(clampMaxTokensToContext(model16k, { messages } as never, 4096)).toBe(1);

    const budget16k = resolveContextBudget({ modelId: 'qwen-text', nCtxDetected: 16384 });
    const effectiveBudget = resolveEffectiveHistoryBudget(budget16k);
    expect(effectiveBudget).toBe(Math.min(budget16k.historyBudget, SMALL_TIER_HISTORY_BUDGET_CAP));
    // SA4E-445: peer workers keep the FULL history budget (no 2800 cap).
    expect(resolveEffectiveHistoryBudget(budget16k, true)).toBe(budget16k.historyBudget);
  });

  it('Layer 1b: eviction zeroes cloned usage WITHOUT mutating the transcript; pi-ai recomputes < 12.288', () => {
    const { messages, staleAssistant } = staleConversation();
    const budget16k = resolveContextBudget({ modelId: 'qwen-text', nCtxDetected: 16384 });
    const { messages: out, usageResetCount } = applySessionContextEviction(messages, {
      historyBudgetTokens: resolveEffectiveHistoryBudget(budget16k), nCtx: 16384,
    });
    expect(usageResetCount).toBeGreaterThanOrEqual(1);
    // The original transcript object MUST NOT be mutated!
    expect((staleAssistant as unknown as { usage: { totalTokens: number } }).usage.totalTokens).toBe(12651);
    for (const m of out) {
      if ((m as { role?: string }).role === 'assistant') {
        expect((m as unknown as { usage?: { totalTokens: number } }).usage?.totalTokens).toBe(0);
      }
    }
    const afterEst = estimateContextTokens({ messages: out } as never).tokens;
    expect(afterEst).toBeLessThan(12288);
    expect(clampMaxTokensToContext({ contextWindow: 16384, maxTokens: 4096 } as never, { messages: out } as never, 4096)).toBeGreaterThan(1024);
  });

  it('strips historical thinking blocks and resets assistant usage (original untouched)', () => {
    const rawMessages = thinkingConversation();
    const { messages: out, thinkingStrippedCount } = applySessionContextEviction(rawMessages, { historyBudgetTokens: 10000 });
    expect(thinkingStrippedCount).toBe(2);
    const asst1 = out[2] as unknown as { content: Array<{ type: string }> };
    expect(asst1.content.some((b) => b.type === 'thinking')).toBe(false);
    expect(asst1.content).toEqual([{ type: 'toolCall', id: 'tc-old-1', name: 'search_symbols', arguments: { q: 'status' } }]);
    const asst2 = out[4] as unknown as { content: Array<{ type: string; text: string }> };
    expect(asst2.content.some((b) => b.type === 'thinking')).toBe(false);
    expect(asst2.content).toEqual([{ type: 'text', text: 'Here is the answer.' }]);
    // Raw transcript messages are NOT mutated!
    expect((rawMessages[2] as unknown as { content: unknown[] }).content).toHaveLength(2);
    expect((rawMessages[4] as unknown as { content: unknown[] }).content).toHaveLength(2);
  });
});