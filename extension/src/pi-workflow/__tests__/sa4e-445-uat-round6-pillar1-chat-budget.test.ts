/**
 * SA4E-445 VÒNG 6 — TRỤ CỘT 1 — ngân sách eviction CHAT tách khỏi ngưỡng 5.500 của mem_search.
 *
 * THE ROOT CAUSE (the directive): `session-eviction-budget.ts:129` truyền `safe`
 * (= `memSafeThresholdTokens`, ≤ 5.500 ở tier 16K) vào `performEviction` ⇒ ngân
 * sách của CHAT bị kẹp theo ngưỡng của mem_search ⇒ worker bị evict mất file
 * ngay sau Turn 1 (75% × 5.500 = 4.125 tokens ≈ 12.3K ký tự ⇒ dupRead 1..5).
 *
 * THE FIX (Vòng 6 — Trụ cột 1): HAI ngân sách ĐỘC LẬP:
 *   - MEM (bước 1 + bước 3): `safe = memSafeThresholdTokens(opts)` (≤ 5.500 ở 16K);
 *   - CHAT (bước 2): `chatEvictionBudgetTokens(opts)` = min(historyBudget, 8.500)
 *     ở tier nhỏ (16K), = historyBudget ở tier lớn.
 *
 * HAI ƯỚC LƯỢNG TOKEN (đừng lẫn):
 *   - `estimateWireTokens` (chars/3) — của eviction (SA4E-421);
 *   - `textTokens` (chars/4) — của ngân sách mem (Vòng 2.5).
 *   ⇒ 2 lượt read 7.500 ký tự = 2.500 tokens (chars/3) mỗi lượt = 5.000 tokens.
 */
import { describe, it, expect } from 'vitest';
import type { Message } from '@earendil-works/pi-ai';
import { applySessionContextEviction } from '../session-host/session-eviction-apply.js';
import {
  chatEvictionBudgetTokens, WORKER_16K_CHAT_BUDGET_CAP,
} from '../session-host/session-eviction-budget.js';
import {
  MEM_SEARCH_COMPACTED_MARKER, MEM_SEARCH_SAFE_THRESHOLD_TOKENS,
} from '../session-host/mem-search-compaction.js';
import { flattenContent } from '../transcript-compaction/messages.js';
import { memResultText } from './sa4e-445-vong25-mem-fixtures.js';

const TIER_16K = 16384;
const TIER_BIG = 32768;
const WORKER_BUDGET = 9500;
/** 7.500 ký tự = 2.500 tokens (chars/3 — estimator của eviction). */
const READ_CHARS = 7500;
/** 75% của ngân sách CHAT cũ (5.500) — ngưỡng evict sớm của Vòng 5. */
const OLD_TRIGGER_TOKENS = 4125;

/** Một lượt `read_code_block` của worker (kết quả tool của CHAT). */
function readResult(id: string, chars = READ_CHARS): Message {
  return {
    role: 'toolResult', toolCallId: id, toolName: 'read_code_block',
    content: [{ type: 'text', text: 'x'.repeat(chars) }], timestamp: 0,
  } as Message;
}

/** Kết quả `mem_search` của transcript. */
function memMessage(text: string): Message {
  return {
    role: 'toolResult', toolCallId: 'tc-mem', toolName: 'mem_search',
    content: [{ type: 'text', text }], timestamp: 0,
  } as Message;
}

/** Tin nhắn user của worker (bối cảnh nhỏ — không tính vào ngân sách). */
function userMsg(): Message {
  return { role: 'user', content: 'review the module', timestamp: 0 } as Message;
}

/** Text của một tool result của transcript (theo `toolCallId`). */
function textOf(messages: ReadonlyArray<Message>, id: string): string {
  const found = messages.find((m) => (m as { toolCallId?: string }).toolCallId === id);
  return found ? flattenContent((found as { content?: unknown }).content) : '';
}

describe('SA4E-445 Vòng 6 — Trụ cột 1 — CHAT giữ ngân sách riêng (không bị kẹp 5.500)', () => {
  it('(a) worker 16K, historyBudget 9.500 ⇒ 2 lượt read (~5.000 tokens) KHÔNG bị evict sớm', () => {
    const messages: Message[] = [userMsg(), readResult('tc-read-1'), readResult('tc-read-2')];
    const out = applySessionContextEviction(messages, { historyBudgetTokens: WORKER_BUDGET, nCtx: TIER_16K });
    // Transcript VẪN vượt ngưỡng cũ (75% × 5.500 = 4.125) — nhưng ngưỡng mới là 6.375.
    expect(out.result?.tokensBefore ?? 0).toBeGreaterThan(OLD_TRIGGER_TOKENS);
    expect(out.result?.evictedCount ?? 0).toBe(0);
    expect(out.result?.prunedCount ?? 0).toBe(0);
    // Cả 2 lượt read còn nguyên trong context (KHÔNG tombstone).
    expect(textOf(out.messages, 'tc-read-1')).toHaveLength(READ_CHARS);
    expect(textOf(out.messages, 'tc-read-2')).toHaveLength(READ_CHARS);
  });

  it('(b) mem_search payload VẪN bị nén theo ngưỡng 5.500 (contract Vòng 2.5)', () => {
    const raw = memResultText(8, 61052);
    const messages: Message[] = [
      userMsg(), readResult('tc-read-1'), readResult('tc-read-2'), memMessage(raw),
    ];
    const out = applySessionContextEviction(messages, { historyBudgetTokens: WORKER_BUDGET, nCtx: TIER_16K });
    const memText = textOf(out.messages, 'tc-mem');
    expect(out.memCompactedCount ?? 0).toBeGreaterThan(0);
    expect(memText).toContain(MEM_SEARCH_COMPACTED_MARKER);
    expect(memText).toContain('#653347');
    expect(memText).toContain('documents/SA4E-445/BRD.md');
    expect(memText).not.toContain('Content: xxxx');
    // Ngân sách CHAT độc lập ⇒ 2 lượt read vẫn còn nguyên.
    expect(out.result?.evictedCount ?? 0).toBe(0);
    expect(textOf(out.messages, 'tc-read-2')).toHaveLength(READ_CHARS);
  });

  it('(c) historyBudget 5.500 ở tier 16K ⇒ chatBudget = 5.500 (KHÔNG hồi quy)', () => {
    const messages: Message[] = [userMsg(), readResult('tc-read-1'), readResult('tc-read-2')];
    const out = applySessionContextEviction(messages, {
      historyBudgetTokens: MEM_SEARCH_SAFE_THRESHOLD_TOKENS, nCtx: TIER_16K,
    });
    // Ngưỡng cũ (4.125) VẪN phải bắn — chatBudget không được nâng lên 8.500.
    expect(out.result?.tokensBefore ?? 0).toBeGreaterThan(OLD_TRIGGER_TOKENS);
    expect(out.result?.evictedCount ?? 0).toBeGreaterThan(0);
  });

  it('(d) tier lớn (32K) ⇒ chatBudget = historyBudgetTokens (hành vi cũ)', () => {
    const messages: Message[] = [userMsg(), readResult('tc-read-1', 10500), readResult('tc-read-2', 10500)];
    const out = applySessionContextEviction(messages, { historyBudgetTokens: WORKER_BUDGET, nCtx: TIER_BIG });
    // 7.000 tokens < 75% × 9.500 = 7.125 ⇒ KHÔNG evict (nếu bị cap 8.500 thì sẽ evict).
    expect(out.result?.tokensBefore ?? 0).toBeLessThanOrEqual(7125);
    expect(out.result?.evictedCount ?? 0).toBe(0);
    expect(textOf(out.messages, 'tc-read-2')).toHaveLength(10500);
  });
});

describe('SA4E-445 Vòng 6 — Trụ cột 1 — công thức của ngân sách CHAT', () => {
  it('(e) chatEvictionBudgetTokens trả đúng giá trị ở (c) và (d)', () => {
    expect(chatEvictionBudgetTokens({ historyBudgetTokens: MEM_SEARCH_SAFE_THRESHOLD_TOKENS, nCtx: TIER_16K }))
      .toBe(MEM_SEARCH_SAFE_THRESHOLD_TOKENS);
    expect(chatEvictionBudgetTokens({ historyBudgetTokens: WORKER_BUDGET, nCtx: TIER_16K }))
      .toBe(WORKER_16K_CHAT_BUDGET_CAP);
    expect(chatEvictionBudgetTokens({ historyBudgetTokens: WORKER_BUDGET, nCtx: TIER_BIG }))
      .toBe(WORKER_BUDGET);
    expect(WORKER_16K_CHAT_BUDGET_CAP).toBe(8500);
  });

  it('(f) không có nCtx (tier lớn) ⇒ chatBudget = historyBudgetTokens (không cap)', () => {
    expect(chatEvictionBudgetTokens({ historyBudgetTokens: WORKER_BUDGET })).toBe(WORKER_BUDGET);
    expect(chatEvictionBudgetTokens({ historyBudgetTokens: 200, nCtx: TIER_16K }))
      .toBeGreaterThanOrEqual(512);
  });
});
