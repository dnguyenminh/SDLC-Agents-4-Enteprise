/**
 * SA4E-454 Đợt 2 — 1B-C: at nCtx > 16384 the resolved-error + thinking
 * compaction runs ONLY when the transcript total (text + thinking + toolCall
 * + toolResult via the existing estimator) reaches ~80% of the history
 * budget. At nCtx ≤ 16384 / undefined the OLD behaviour is byte-exact
 * (always compact). The caller's `opts` object is never mutated.
 */
import { describe, it, expect } from 'vitest';
import type { Message } from '@earendil-works/pi-ai';
import { applySessionContextEviction } from '../session-eviction-apply.js';

/** textTokens = ceil(chars/4): 400 chars ⇒ 100 tokens, 100 chars ⇒ 25 tokens. */
const BIG = 'x'.repeat(400);
const SMALL = 'x'.repeat(100);

function transcript(payload: string, thinking = 'historical reasoning '.repeat(50)): Message[] {
  return [
    { role: 'user', content: payload } as Message,
    {
      role: 'assistant',
      content: [
        { type: 'thinking', thinking },
        { type: 'text', text: 'working on it' },
      ],
    } as unknown as Message,
    // A SUPERSEDED failed tool result (a success follows it) ⇒ compactable.
    { role: 'toolResult', toolCallId: 't1', toolName: 'read', isError: true, content: [{ type: 'text', text: 'ENOENT: no such file "gone.ts"' }] } as unknown as Message,
    { role: 'toolResult', toolCallId: 't2', toolName: 'read', isError: false, content: [{ type: 'text', text: 'export {}' }] } as unknown as Message,
  ];
}

const BUDGET = 100; // 80% high-water = 80 tokens = 320 chars

describe('SA4E-454 1B-C — high-window gate of the thinking/error compaction', () => {
  it('nCtx ≤ 16384: compaction ALWAYS runs (old behaviour, byte-exact)', () => {
    const out = applySessionContextEviction(transcript(SMALL), { historyBudgetTokens: BUDGET, nCtx: 16384 });
    expect(out.resolvedErrorsCompacted).toBe(1);
    expect(out.thinkingStrippedCount).toBe(1);
  });

  it('nCtx undefined: compaction ALWAYS runs (old behaviour)', () => {
    const out = applySessionContextEviction(transcript(SMALL), { historyBudgetTokens: BUDGET });
    expect(out.resolvedErrorsCompacted).toBe(1);
    expect(out.thinkingStrippedCount).toBe(1);
  });

  it('nCtx > 16384 and total < 80% of the budget ⇒ compaction is SKIPPED', () => {
    // SMALL (25 tokens) + tiny thinking + short tool results ⇒ total ~40 tokens
    // of the 100-token budget (< 80) ⇒ gate closed.
    const out = applySessionContextEviction(transcript(SMALL, 'short'), { historyBudgetTokens: BUDGET, nCtx: 32768 });
    expect(out.resolvedErrorsCompacted).toBe(0);
    expect(out.thinkingStrippedCount).toBe(0);
    const asst = out.messages[1] as unknown as { content: Array<{ type: string }> };
    expect(asst.content.some((b) => b.type === 'thinking')).toBe(true); // thinking kept
  });

  it('nCtx > 16384 and total ≥ 80% of the budget ⇒ compaction runs', () => {
    // BIG = 100 tokens ≥ 80 ⇒ gate open (the budget pass then compacts to ~50%).
    const out = applySessionContextEviction(transcript(BIG), { historyBudgetTokens: BUDGET, nCtx: 32768 });
    expect(out.resolvedErrorsCompacted).toBe(1);
    expect(out.thinkingStrippedCount).toBe(1);
  });

  it('the caller opts object is never mutated', () => {
    const opts = Object.freeze({ historyBudgetTokens: BUDGET, nCtx: 32768 });
    applySessionContextEviction(transcript(BIG), opts);
    expect(opts).toEqual({ historyBudgetTokens: BUDGET, nCtx: 32768 });
  });
});
