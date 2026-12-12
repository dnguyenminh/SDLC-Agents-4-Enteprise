/**
 * SA4E-445 PHẦN 12 (FF5..FF8) — the regression suite of the SECOND review.
 *
 * The nits of the second external review of PHẦN 11 (see
 * `sa4e-445-uat-ff1-ff4.test.ts` for FF1..FF4):
 *
 *   FF5 the transcript merge dropped the text of the follow-up when the
 *       anchor carried only an image;
 *   FF6 the turn-error resolver threw a TypeError on a non-Error rejection;
 *   FF7 a CRLF split across two chunks was counted as TWO newlines (the
 *       paragraph break was clamped away one newline too early);
 *   FF8 the same conclusion (thinking + result text) was shown twice.
 */
import { describe, it, expect } from 'vitest';
import { mergeConsecutiveUserMessages } from '../transcript-compaction/turn-pruner-merge.js';
import { resolveTurnError } from '../pi-workflow-adapter/stream-loop-turn-errors.js';
import { StreamNewlineClamp } from '../../mcp/stream-newline-clamp.js';
import { sectionsOf } from '../peer/worker-compaction-block-sections.js';
import { makeFixture, FIXTURE_FILE } from './helpers/sa4e-445-cc-fixtures.js';

// ── FF5 — the merge keeps the text ───────────────────────────────────────────

describe('SA4E-445 FF5 — the merge keeps the text of the follow-up', () => {
  it('keeps the text when the anchor carries only an image', () => {
    const messages = [
      { role: 'user', content: [{ type: 'image', data: 'xx' }] },
      { role: 'user', content: 'look at this' },
    ] as never[];
    const out = mergeConsecutiveUserMessages(messages);
    const blocks = (out[0] as { content?: unknown }).content as Array<{ type?: string; text?: string }>;
    expect(blocks.some((b) => b.type === 'image')).toBe(true);
    expect(blocks.map((b) => b.text ?? '').join(' ')).toContain('look at this');
  });
});

// ── FF6 — a non-Error rejection is a deterministic outcome ───────────────────

describe('SA4E-445 FF6 — a non-Error rejection is a deterministic outcome', () => {
  it('does NOT throw when the provider rejects with a string', () => {
    const outcome = resolveTurnError(
      {} as never, 'provider exploded', { hasSynthesized: false } as never, {} as never,
    );
    expect(outcome.kind).toBe('throw');
  });
});

// ── FF7 — the CRLF split across two chunks ───────────────────────────────────

describe('SA4E-445 FF7 — a CRLF split across two chunks is ONE newline', () => {
  it('keeps the paragraph break when the CRLF is split over two chunks', () => {
    const clamp = new StreamNewlineClamp();
    const out = clamp.clamp('s1', 'a\r') + clamp.clamp('s1', '\n') + clamp.clamp('s1', '\n');
    expect(out).toBe('a\r\n\n');
  });

  it('still caps the consecutive newlines of one stream at 2', () => {
    const clamp = new StreamNewlineClamp();
    const out = clamp.clamp('s2', 'a\r') + clamp.clamp('s2', '\n\r') + clamp.clamp('s2', '\n');
    expect((out.match(/\r\n/g) ?? []).length).toBe(2);
  });
});

// ── FF8 — the same conclusion is not shown twice ─────────────────────────────

describe('SA4E-445 FF8 — the same conclusion is not shown twice', () => {
  it('dedupes a conclusion that is in the thinking AND in the result text', () => {
    const fixture = makeFixture({ start: 1, end: 3 });
    try {
      const line = `FINDING: ${FIXTURE_FILE}:2 — the value is hard-coded`;
      const sections = sectionsOf({
        task: 'review the module', role: 'qa-agent',
        sessionId: fixture.sessionId, workspaceRoot: fixture.root,
        resultText: line, toolCalls: 3, thinking: line,
      });
      const decisions = sections.find((s) => s.title === 'Decisions');
      expect(decisions?.lines.join('\n')).toContain(FIXTURE_FILE);
      expect(decisions?.lines.join('\n').match(/thing\.ts/g) ?? []).toHaveLength(1);
    } finally {
      fixture.cleanup();
    }
  });
});
