/**
 * SA4E-445 Vòng 2.5 — the RUNTIME half of the SM AC-check (M5: the
 * `mem_search` compaction).
 *
 * THE MEASURED DEFECT (UAT r2): ONE `mem_search` returned 61.050 chars
 * (15.263 tokens) ⇒ the 16K worker died before it wrote its report (the
 * "context overflow" of Bug 3) and the guard counted the RAW payload ⇒ the
 * 70% headroom brake measured a context that was practically EMPTY.
 */
import { describe, it, expect } from 'vitest';
import {
  compactMemSearchText, estimateContextTokensOfResult, memOffloadNote,
  MEM_SEARCH_COMPACT_MAX_CHARS, MEM_SEARCH_COMPACT_MIN_CHARS, MEM_SEARCH_COMPACTED_MARKER,
  MEM_SEARCH_SAFE_THRESHOLD_TOKENS,
} from '../session-host/mem-search-compaction.js';
import { memSearchPatch } from '../session-host/mem-search-offload.js';
import { compactMemResultsToBudget } from '../transcript-compaction/mem-budget-compactor.js';
import { repoRoot } from './sa4e-445-vong25-ac-fixtures.js';

const REPO = repoRoot();

/** A `mem_search` result of the REAL shape (the ID + the title + the path). */
const RAW = [
  'Found 2 results:',
  '',
  '[REQUIREMENT] The business rule 0 of the reviewed ticket',
  '  ID: 653347 | Tier: project | Scope: PROJECT | Source: documents/SA4E-445/BRD.md | Score: 0.91',
  `  Content: ${'x'.repeat(6000)}`,
  '',
  '[ARCHITECTURE] The design decision 1 of the reviewed ticket',
  '  ID: 653348 | Tier: project | Scope: PROJECT | Source: documents/SA4E-445/TDD.md | Score: 0.88',
  `  Content: ${'y'.repeat(6000)}`,
].join('\n');

describe('SA4E-445 Vòng 2.5 — M5 (runtime): the mem_search compaction', () => {
  it('M5-R1 the compaction keeps the ID, the title and the path of every entry', () => {
    const out = compactMemSearchText(RAW, { offloadNote: memOffloadNote(RAW.length, 'entry-1') });
    expect(out.text).toContain(MEM_SEARCH_COMPACTED_MARKER);
    expect(out.text).toContain('#653347');
    expect(out.text).toContain('#653348');
    expect(out.text).toContain('documents/SA4E-445/BRD.md');
    expect(out.text).toContain('documents/SA4E-445/TDD.md');
    expect(out.text.length).toBeLessThanOrEqual(MEM_SEARCH_COMPACT_MAX_CHARS + 200);
  });

  it('M5-R2 the accounting NEVER under-counts the real compacted result', () => {
    const counted = estimateContextTokensOfResult('mem_search', RAW);
    const real = compactMemSearchText(RAW, { offloadNote: memOffloadNote(RAW.length, 'entry-1') }).text;
    expect(counted).toBeGreaterThanOrEqual(Math.ceil(real.length / 4));
  });

  it('M5-R3 a small result is NOT compacted (the estimate stays the raw size)', () => {
    expect(estimateContextTokensOfResult('mem_search', 'short')).toBe(Math.ceil('short'.length / 4));
    const event = {
      toolName: 'mem_search', toolCallId: 'tc', input: { query: 'rules' }, isError: false,
      content: [{ type: 'text', text: 'short' }],
    };
    expect(memSearchPatch(event, 'session-1', REPO)).toBeUndefined();
  });

  it('M5-R4 the compaction threshold is 4.000 chars and the safe threshold 5.500 tokens', () => {
    expect(MEM_SEARCH_COMPACT_MIN_CHARS).toBe(4000);
    expect(MEM_SEARCH_SAFE_THRESHOLD_TOKENS).toBe(5500);
  });

  it('M5-R5 the budget pass keeps chat + mem ≤ the safe threshold', () => {
    const chars4 = (t: string): number => Math.ceil(t.length / 4);
    const messages = [
      { role: 'user', content: 'c'.repeat(4000 * 4), timestamp: 0 },
      { role: 'toolResult', toolCallId: 'tc', toolName: 'mem_search', content: [{ type: 'text', text: RAW }], timestamp: 0 },
    ] as never[];
    const out = compactMemResultsToBudget(messages, MEM_SEARCH_SAFE_THRESHOLD_TOKENS, { estimateTokens: chars4 });
    const total = out.messages.reduce((sum, m) => {
      const content = (m as { content?: unknown }).content;
      const text = typeof content === 'string'
        ? content
        : (content as Array<{ text?: string }>).map((c) => c.text ?? '').join('');
      return sum + chars4(text);
    }, 0);
    expect(total).toBeLessThanOrEqual(MEM_SEARCH_SAFE_THRESHOLD_TOKENS);
    expect(out.compactedCount).toBe(1);
  });

  it('M5-R6 the budget pass is a no-op when the transcript already fits', () => {
    const chars4 = (t: string): number => Math.ceil(t.length / 4);
    const out = compactMemResultsToBudget(
      [{ role: 'user', content: 'short', timestamp: 0 }] as never[],
      MEM_SEARCH_SAFE_THRESHOLD_TOKENS,
      { estimateTokens: chars4 },
    );
    expect(out.compactedCount).toBe(0);
    expect(out.memAfterTokens).toBe(out.memBeforeTokens);
  });
});
