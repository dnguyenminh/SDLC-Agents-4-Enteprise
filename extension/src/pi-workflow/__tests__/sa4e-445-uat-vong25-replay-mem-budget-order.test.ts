/**
 * SA4E-445 vá 4 — REPLAY of the DYNAMIC `mem_search` compaction.
 *
 * THE TWO TIERS:
 *   - Tầng 1 (`memSearchPatch`): the payload gives way ONLY when the chat +
 *     the payload cross the safe threshold of the tier. Below it the payload
 *     stays 100% (the compaction drops the `Content:` of every entry — it is
 *     LOSSY, so it must not run for nothing).
 *   - Tầng 2 (`applySessionContextEviction`): the THREE steps in the right
 *     order — mem first (the shape), the chat only when the total still does
 *     not fit, the tombstone only as the last resort.
 *
 * THE THREE REPLAYS (the review of the Vòng 2.5 build):
 *   1. chat 1.000 + mem 1.500 (6.000 chars), safe 5.500 ⇒ the patch is a
 *      NO-OP (the payload fits — it must stay 100%);
 *   2. chat 2.000 + mem 15.263 (61 KB), safe 5.500 ⇒ ONLY the mem payload is
 *      compacted (the chat is untouched: evictedCount = 0, prunedCount = 0);
 *   3. chat 4.800 + mem 6.000, safe 5.500 ⇒ the mem gives way FIRST, the chat
 *      is evicted only then, and the mem keeps its ID + title (no tombstone).
 */
import { describe, it, expect } from 'vitest';
import type { Message } from '@earendil-works/pi-ai';
import { memSearchPatch } from '../session-host/mem-search-offload.js';
import { applySessionContextEviction } from '../session-host/session-eviction-apply.js';
import {
  MEM_SEARCH_COMPACTED_MARKER, MEM_SEARCH_SAFE_THRESHOLD_TOKENS,
} from '../session-host/mem-search-compaction.js';
import { flattenContent } from '../transcript-compaction/messages.js';
import { memResultText } from './sa4e-445-vong25-mem-fixtures.js';

const SAFE = MEM_SEARCH_SAFE_THRESHOLD_TOKENS;

/** A `mem_search` payload with N entries and ~totalChars chars. */
function memPayload(entries: number, totalChars: number): string {
  const head = `Found ${entries} results:\n`;
  const fixed = 174;
  const per = Math.max(1, Math.floor((totalChars - head.length - entries * fixed) / entries));
  const parts = [head];
  for (let i = 0; i < entries; i++) {
    parts.push(`[REQUIREMENT] The business rule ${i} of the reviewed ticket\n`);
    parts.push(`  ID: ${653347 + i} | Tier: project | Scope: PROJECT | Source: documents/SA4E-445/BRD.md | Score: 0.${900 - i}\n`);
    parts.push(`  Content: ${'x'.repeat(per)}\n\n`);
  }
  return parts.join('');
}

/** The payload of the replay 1 (exactly 6.000 chars = 1.500 tokens). */
function sizedPayload(totalChars: number, entries: number): string {
  const base = memPayload(entries, totalChars);
  return base.length <= totalChars ? base + 'x'.repeat(totalChars - base.length) : base.slice(0, totalChars);
}

/** The `tool_result` event of one `mem_search` call (the patch input). */
function memEvent(text: string) {
  return {
    toolName: 'mem_search', toolCallId: 'tc-mem', input: { query: 'rules' }, isError: false,
    content: [{ type: 'text', text }],
  };
}

/** An OLD tool result of the chat (evictable). */
function readResult(id: string, chars: number): Message {
  return {
    role: 'toolResult', toolCallId: id, toolName: 'read_code_block',
    content: [{ type: 'text', text: 'x'.repeat(chars) }], timestamp: 0,
  } as Message;
}

/** The `mem_search` result of the transcript. */
function memMessage(text: string): Message {
  return {
    role: 'toolResult', toolCallId: 'tc-mem', toolName: 'mem_search',
    content: [{ type: 'text', text }], timestamp: 0,
  } as Message;
}

/** The tokens of a transcript (chars/4 — the estimator of the P0 path). */
function tokensOf(messages: ReadonlyArray<Message>): number {
  return messages.reduce((sum, m) => sum + Math.ceil(flattenContent((m as { content?: unknown }).content).length / 4), 0);
}

/** The text of the mem result of a transcript. */
function memTextOf(messages: ReadonlyArray<Message>): string {
  const found = messages.find((m) => (m as { toolName?: string }).toolName === 'mem_search');
  return found ? flattenContent((found as { content?: unknown }).content) : '';
}

describe('SA4E-445 vá 4 — Tầng 1: the mem payload gives way ONLY over the threshold', () => {
  it('REPLAY 1: chat 1.000 + mem 1.500 (6.000 chars), safe 5.500 ⇒ the patch is a NO-OP', () => {
    const raw = sizedPayload(6000, 2);
    expect(raw.length).toBe(6000);
    const patched = memSearchPatch(memEvent(raw), 'sess-replay-1', undefined, {
      currentChatTokens: 1000, safeThresholdTokens: SAFE,
    });
    expect(patched).toBeUndefined();
    // The payload stays 100% — the `Content:` of every entry survives.
    expect(raw).toContain('Content:');
  });

  it('REPLAY 1b: the same payload IS compacted when the chat pushes it over the threshold', () => {
    const raw = sizedPayload(6000, 2);
    const patched = memSearchPatch(memEvent(raw), 'sess-replay-1b', undefined, {
      currentChatTokens: 4100, safeThresholdTokens: SAFE,
    });
    const text = (patched?.content ?? []).map((c) => (c as { text?: string }).text ?? '').join('');
    expect(text).toContain(MEM_SEARCH_COMPACTED_MARKER);
    expect(text).toContain('#653347');
    expect(text).toContain('documents/SA4E-445/BRD.md');
    expect(text).not.toContain('Content: xxxx');
  });
});

describe('SA4E-445 vá 4 — Tầng 2: the mem payload gives way BEFORE the chat', () => {
  it('REPLAY 2: chat 2.000 + mem 15.263 (61 KB), safe 5.500 ⇒ ONLY the mem is compacted', () => {
    const raw = memResultText(8, 61052);
    const messages: Message[] = [
      { role: 'user', content: 'c'.repeat(8000), timestamp: 0 } as Message,
      memMessage(raw),
    ];
    const out = applySessionContextEviction(messages, { historyBudgetTokens: SAFE, nCtx: 16384 });
    expect(out.result?.evictedCount ?? 0).toBe(0);
    expect(out.result?.prunedCount ?? 0).toBe(0);
    const memText = memTextOf(out.messages);
    expect(memText).toContain(MEM_SEARCH_COMPACTED_MARKER);
    expect(memText).toContain('#653347');
    expect(memText).not.toContain('Content: xxxx');
    expect(tokensOf(out.messages)).toBeLessThanOrEqual(SAFE);
  });

  it('REPLAY 3: chat 4.800 + mem 6.000, safe 5.500 ⇒ mem first, chat only when it still does not fit', () => {
    const raw = sizedPayload(24000, 40);
    const messages: Message[] = [
      { role: 'user', content: 'review the module', timestamp: 0 } as Message,
      readResult('tc-read-old', 9600),
      readResult('tc-read-new', 9600),
      memMessage(raw),
    ];
    const out = applySessionContextEviction(messages, { historyBudgetTokens: SAFE, nCtx: 16384 });
    // The chat was evicted (the old read) — the mem was NOT tombstoned.
    expect(out.result?.evictedCount ?? 0).toBeGreaterThan(0);
    const memText = memTextOf(out.messages);
    expect(memText).toContain(MEM_SEARCH_COMPACTED_MARKER);
    expect(memText).toContain('#653347');
    expect(memText).toContain('The business rule 0 of the reviewed ticket');
    expect(memText).not.toContain('Content: xxxx');
    expect(memText).not.toContain('was dropped to fit the context budget');
    expect(tokensOf(out.messages)).toBeLessThanOrEqual(SAFE);
  });

  it('REPLAY 3b: a transcript that already fits is NOT touched at all', () => {
    const messages: Message[] = [
      { role: 'user', content: 'review the module', timestamp: 0 } as Message,
      memMessage(sizedPayload(6000, 2)),
    ];
    const out = applySessionContextEviction(messages, { historyBudgetTokens: SAFE, nCtx: 16384 });
    expect(out.result?.evictedCount ?? 0).toBe(0);
    expect(out.result?.prunedCount ?? 0).toBe(0);
    expect(out.memCompactedCount ?? 0).toBe(0);
    expect(memTextOf(out.messages)).toContain('Content:');
  });
});
