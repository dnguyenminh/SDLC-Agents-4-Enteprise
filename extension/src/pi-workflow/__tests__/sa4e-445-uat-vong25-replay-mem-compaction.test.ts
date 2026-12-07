/**
 * SA4E-445 Vòng 2.5 — REPLAY of the `mem_search` CONTEXT OVERFLOW (Bug 3).
 *
 * THE MEASURED DEFECTS (UAT r2):
 *   1. ONE `mem_search` returned 61.050 chars (15.263 tokens) ⇒ the 16K worker
 *      died before it wrote its report (the context overflow);
 *   2. the guard counted the RAW payload ⇒ the 70% headroom brake measured a
 *      context that was practically EMPTY.
 *
 * THE FIX (two tiers):
 *   - Tầng 1: the `mem_search` result is compacted BEFORE it enters the
 *     context (the ID + the title + the path of every entry; the raw payload
 *     is offloaded to the session temp-KB — see the tool-feedback replay);
 *   - Tầng 2: the transcript keeps `chat + mem <= 5.500` tokens at the 16K
 *     tier (the mem payloads are re-derivable — they give way first).
 */
import { describe, it, expect } from 'vitest';
import {
  compactMemSearchText, estimateContextTokensOfResult, MEM_SEARCH_COMPACTED_MARKER,
  MEM_SEARCH_SAFE_THRESHOLD_TOKENS,
} from '../session-host/mem-search-compaction.js';
import { memSearchPatch } from '../session-host/mem-search-offload.js';
import { compactMemResultsToBudget } from '../transcript-compaction/mem-budget-compactor.js';
import { memSafeThresholdTokens } from '../session-host/session-eviction-apply.js';
import { createRepetitiveToolCallGuard } from '../session-host/repetitive-tool-call-guard.js';
import { flattenContent } from '../transcript-compaction/messages.js';
import { chatMessage, chars4, memMessage, memResultText, totalTokens } from './sa4e-445-vong25-mem-fixtures.js';

const CHAT_TOKENS = 2000;
const MEM_BIG_TOKENS = 15263;
const THRESHOLD = MEM_SEARCH_SAFE_THRESHOLD_TOKENS;

/** The `tool_result` event of one `mem_search` call (the patch input). */
function memEvent(text: string) {
  return {
    toolName: 'mem_search', toolCallId: 'tc-mem', input: { query: 'rules' }, isError: false,
    content: [{ type: 'text', text }],
  };
}

describe('SA4E-445 Vòng 2.5 — Tầng 2: chat + mem <= 5.500 at the 16K tier', () => {
  it('MỤC 5-1: 2.000 + 500 <= 5.500 ⇒ the transcript is UNCHANGED', () => {
    const messages = [chatMessage(CHAT_TOKENS), memMessage(500)];
    const result = compactMemResultsToBudget(messages, THRESHOLD, { estimateTokens: chars4 });
    expect(result.compactedCount).toBe(0);
    expect(result.messages).toHaveLength(2);
    expect(totalTokens(result.messages)).toBeLessThanOrEqual(THRESHOLD);
  });

  it('MỤC 5-2: 2.000 + 15.263 ⇒ the mem payload gives way', () => {
    const messages = [chatMessage(CHAT_TOKENS), memMessage(MEM_BIG_TOKENS)];
    expect(totalTokens(messages)).toBeGreaterThan(THRESHOLD);
    const result = compactMemResultsToBudget(messages, THRESHOLD, { estimateTokens: chars4 });
    expect(result.compactedCount).toBe(1);
    expect(totalTokens(result.messages)).toBeLessThanOrEqual(THRESHOLD);
    const text = flattenContent((result.messages[1] as { content?: unknown }).content);
    expect(text).toContain(MEM_SEARCH_COMPACTED_MARKER);
  });

  it('MỤC 5-3: 4.800 + 6.000 ⇒ the total fits the threshold', () => {
    const messages = [chatMessage(4800), memMessage(6000)];
    const result = compactMemResultsToBudget(messages, THRESHOLD, { estimateTokens: chars4 });
    expect(totalTokens(result.messages)).toBeLessThanOrEqual(THRESHOLD);
  });

  it('MỤC 5-4: 5.200 + 6.000 ⇒ the total fits the threshold', () => {
    const messages = [chatMessage(5200), memMessage(6000)];
    const result = compactMemResultsToBudget(messages, THRESHOLD, { estimateTokens: chars4 });
    expect(totalTokens(result.messages)).toBeLessThanOrEqual(THRESHOLD);
  });

  it('MỤC 5-5: the safe threshold of the 16K tier is 5.500 tokens', () => {
    expect(memSafeThresholdTokens({ historyBudgetTokens: 12000, nCtx: 16384 })).toBe(THRESHOLD);
    expect(memSafeThresholdTokens({ historyBudgetTokens: 2000, nCtx: 16384 })).toBe(2000);
    expect(memSafeThresholdTokens({ historyBudgetTokens: 12000, nCtx: 65536 })).toBe(12000);
  });
});

describe('SA4E-445 Vòng 2.5 — the compacted result keeps ID + title + path', () => {
  it('MỤC 5-6: the compaction keeps the ID, the title and the path of every entry', () => {
    const raw = memResultText(3, 6000);
    const compacted = compactMemSearchText(raw);
    expect(compacted.text).toContain('#653347');
    expect(compacted.text).toContain('The business rule 0 of the reviewed ticket');
    expect(compacted.text).toContain('documents/SA4E-445/BRD.md');
    expect(compacted.text.length).toBeLessThan(raw.length);
  });

  it('MỤC 5-7: the compaction is idempotent (a compacted result keeps its entries)', () => {
    const raw = memResultText(3, 6000);
    const once = compactMemSearchText(raw);
    const twice = compactMemSearchText(once.text);
    expect(twice.kept).toBe(once.kept);
    expect(twice.text).toContain('#653347');
  });

  it('MỤC 5-8: the guard counts the COMPACTED size (not the raw payload)', () => {
    const raw = memResultText(8, 61052);
    // SA4E-445 vá 4: the SDK applies the `tool_result` patch BEFORE it emits
    // `tool_execution_end` ⇒ the guard measures the POST-PATCH result.
    const patched = memSearchPatch(memEvent(raw));
    const counted = estimateContextTokensOfResult('mem_search', patched);
    expect(counted).toBeLessThan(1000);
    expect(counted).toBeLessThan(chars4(raw));
  });
});

describe('SA4E-445 Vòng 2.5 — the guard never trips on a compacted mem payload', () => {
  it('MỤC 5-9: a 61.052-char mem_search does NOT cross the headroom', () => {
    const guard = createRepetitiveToolCallGuard({ abort: async () => {} }, {}, {
      enforceTurnBudgets: true, usableTokens: 8750, maxToolCalls: 50,
    });
    const raw = memResultText(8, 61052);
    const patched = memSearchPatch(memEvent(raw));
    guard.observe({ type: 'tool_execution_start', toolCallId: 'c-1', toolName: 'mem_search', args: { query: 'rules' } });
    guard.observe({ type: 'tool_execution_end', toolCallId: 'c-1', toolName: 'mem_search', result: patched });
    expect(guard.isTripped()).toBe(false);
    expect(guard.getUsedTokens()).toBeLessThan(2000);
  });
});
