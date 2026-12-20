/**
 * SA4E-355 UAT fix #1 — legacy turn history governance unit tests:
 * measureLegacyTurnTokens accounting + compactHistoryToFit trim/compress.
 * The end-to-end measure → compact → REJECT contract is pinned in the sibling
 * legacy-turn-governance.test.ts (shared fixture: legacy-turn-governance.fixture.ts).
 */
import { describe, it, expect } from 'vitest';
import { measureLegacyTurnTokens, compactHistoryToFit } from '../legacy-turn-governance.js';
import { msg, msgOfTokens, baseInput } from './legacy-turn-governance.fixture.js';

describe('measureLegacyTurnTokens — full request accounting (system+history+prompt+tools)', () => {
  it('counts every request component with the conservative wire heuristic (chars/3)', () => {
    const m = measureLegacyTurnTokens(
      baseInput({
        systemPrompt: 's'.repeat(300), // 100 workspace + 1875 SDK base parity = 1975
        history: [msgOfTokens(1000), msgOfTokens(500, 'assistant')], // 1500
        chatInput: 'p'.repeat(3072), // 1024
        tools: [{ name: 't', inputSchema: { a: 'y'.repeat(400) } }], // ~100
      })
    );
    // Workspace prompt + the SDK base prompt (parity with the session gate's
    // DEFAULT_SYSTEM_PROMPT_CHARS accounting = ceil(7500/4) = 1875).
    expect(m.systemTokens).toBe(1975);
    expect(m.historyTokens).toBe(1500);
    expect(m.promptTokens).toBe(1024);
    expect(m.toolSchemaTokens).toBeGreaterThan(0);
    expect(m.totalTokens).toBe(
      m.systemTokens + m.historyTokens + m.promptTokens + m.toolSchemaTokens
    );
  });

  it('never counts role names — content only (deterministic accounting)', () => {
    const m = measureLegacyTurnTokens(baseInput({ history: [msgOfTokens(1000, 'assistant')] }));
    expect(m.historyTokens).toBe(1000);
  });
});

describe('compactHistoryToFit — newest-first trim + compression fallback', () => {
  it('keeps the newest messages that fit the budget (trim-oldest)', () => {
    const history = Array.from({ length: 10 }, (_, i) => msgOfTokens(100));
    const kept = compactHistoryToFit(history, 450);
    // 100k ≤ 450 → the 4 newest survive; the 6 oldest are dropped.
    expect(kept.map((m) => m.content)).toEqual(history.slice(6).map((m) => m.content));
  });

  it('compresses a newest message that does not fit raw but fits compressed', () => {
    // Heading terminates stripExampleSections so 'keep me' survives compression.
    const compressible = msg(`Example:\n${'e'.repeat(3800)}\n\n# Restored\n\nkeep me`);
    const plain = msgOfTokens(1000);
    // Budget fits only the compressed newest; the older plain message cannot fit.
    const kept = compactHistoryToFit([plain, compressible], 500);
    expect(kept).toHaveLength(1);
    expect(kept[0].content.length).toBeLessThan(compressible.content.length);
    expect(kept[0].content).toContain('keep me');
  });

  it('returns an empty array when nothing fits (caller re-measures and rejects)', () => {
    const kept = compactHistoryToFit([msgOfTokens(1000), msgOfTokens(1000)], 10);
    expect(kept).toEqual([]);
  });

  it('negative budget yields an empty history (static alone already overflows)', () => {
    expect(compactHistoryToFit([msgOfTokens(100)], -5)).toEqual([]);
  });

  it('never mutates the input history', () => {
    const history = [msgOfTokens(1000), msgOfTokens(1000)];
    const snapshot = history.map((m) => m.content);
    compactHistoryToFit(history, 500);
    expect(history.map((m) => m.content)).toEqual(snapshot);
  });
});
