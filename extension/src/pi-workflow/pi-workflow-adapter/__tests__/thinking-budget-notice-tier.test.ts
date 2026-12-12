/**
 * SA4E-454 — the thinking-budget UX names the REAL context-window tier.
 *
 * The 16K wording is byte-exact (old assertions stay valid); every larger
 * window names its tier and never claims that it is a small context.
 */
import { describe, expect, it } from 'vitest';
import type { StreamHandler } from '../../../mcp/stream-handler.js';
import {
  buildThinkingBudgetContinuationPrompt,
  buildThinkingBudgetNoticeText,
  emitThinkingBudgetNotice,
} from '../thinking-budget-cap.js';
import { thinkingTierLabel } from '../thinking-budget-cap-window.js';

const LEGACY_EXHAUSTED_NOTICE =
  '_(⏹ Thinking token budget limit reached on small context (<= 16K); stopped here. Narrow the request and retry.)_';
const LEGACY_CONTINUATION_NOTICE =
  '_(↻ Thinking token budget reached for small context — transitioning directly to tool execution…)_';
const LEGACY_CONTEXT_LINE =
  '[SYSTEM NOTE] Your previous turn exceeded the safe thinking token budget on small context window (<= 16K).';

const TIER_CASES: ReadonlyArray<{ nCtx: number; label: string }> = [
  { nCtx: 32768, label: '32K tier' },
  { nCtx: 65536, label: '64K tier' },
  { nCtx: 131072, label: '128K+ tier' },
];

/** Records the notice token emitted through the real stream-handler path. */
function fakeStreamHandler(): { handler: StreamHandler; tokens: string[] } {
  const tokens: string[] = [];
  const handler = {
    emitToken: (_nodeId: string, content: string) => { tokens.push(content); },
    emitComplete: () => undefined,
  } as unknown as StreamHandler;
  return { handler, tokens };
}

/** The first line of the REAL continuation prompt for one window tier. */
function continuationFirstLine(nCtx?: number): string {
  const prompt = buildThinkingBudgetContinuationPrompt('anchor', undefined, undefined, nCtx);
  return prompt.split('\n')[0] ?? '';
}

describe('thinking-budget notices name the real context-window tier', () => {
  it('keeps every 16K notice and continuation line byte-exact', () => {
    expect(buildThinkingBudgetNoticeText(true, 16384)).toBe(LEGACY_EXHAUSTED_NOTICE);
    expect(buildThinkingBudgetNoticeText(false, 16384)).toBe(LEGACY_CONTINUATION_NOTICE);
    expect(continuationFirstLine(16384)).toBe(LEGACY_CONTEXT_LINE);
  });

  it.each(TIER_CASES)('names the $label window without claiming a small context', ({ nCtx, label }) => {
    const exhausted = buildThinkingBudgetNoticeText(true, nCtx);
    const continuing = buildThinkingBudgetNoticeText(false, nCtx);
    const continuation = continuationFirstLine(nCtx);
    expect(exhausted).toContain(`context window (${label})`);
    expect(continuing).toContain(`context window (${label})`);
    expect(continuation).toContain(`context window (${label})`);
    for (const text of [exhausted, continuing, continuation]) {
      expect(text).not.toContain('small context');
      expect(text).not.toContain('(<= 16K)');
    }
  });

  it('uses a neutral unknown tier when the real window size is unavailable', () => {
    expect(thinkingTierLabel(undefined)).toBe('unknown tier');
    expect(thinkingTierLabel(Number.NaN)).toBe('unknown tier');
    expect(thinkingTierLabel(0)).toBe('unknown tier');
    const texts = [
      buildThinkingBudgetNoticeText(true),
      buildThinkingBudgetNoticeText(false),
      continuationFirstLine(),
    ];
    for (const text of texts) {
      expect(text).toContain('context window (tier unknown)');
      expect(text).not.toContain('small context');
      expect(text).not.toContain('(<= 16K)');
    }
  });

  it('emits the tier-aware notice through the real stream-handler path', () => {
    const { handler, tokens } = fakeStreamHandler();
    emitThinkingBudgetNotice(handler, 'node-1', true, 32768);
    expect(tokens).toHaveLength(1);
    expect(tokens[0]).toContain('context window (32K tier)');
    expect(tokens[0]).not.toContain('small context');
    expect(tokens[0]).not.toContain('(<= 16K)');
  });
});
