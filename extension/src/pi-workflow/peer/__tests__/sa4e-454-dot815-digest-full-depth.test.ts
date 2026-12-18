/**
 * SA4E-454 dot 8.7.15 — the compaction digest must be FULL-DEPTH like
 * OpenCode's (user: "compact context phải đầy đủ như OpenCode").
 *
 * Live evidence (session `30227548`): a 128K UI worker whose nCtxDetected was
 * NOT yet probed collapsed its digest to 3 lines/section (0.8K — only the
 * Objective survived), while OpenCode's own compaction carries the complete
 * Work State (Completed/Active/Blocked) + Next Move + files (6.9K out).
 * The fix: an UNKNOWN window is treated as BIG (fail-open to COMPLETE);
 * only a KNOWN small window (≤16384, the leaf budget) keeps the terse cap;
 * the output budget grows 600 → 2000 tokens.
 */
import { describe, it, expect } from 'vitest';
import { buildDigestSectionPrompt } from '../worker-compaction-digest-sections.js';
import { MAX_DIGEST_OUTPUT_TOKENS } from '../worker-compaction-llm.js';

const input = {
  thinking: 'The user wants a team review. I checked panel.js and found an accessibility gap. Next: check the graph widget, then verify the CSP headers before reporting.',
  task: 'review extension/webview-assets',
  files: Array.from({ length: 25 }, (_, i) => `extension/webview-assets/file-${i + 1}.js`),
  toolCalls: 19,
};

describe('dot 8.7.15 — the digest prompt is FULL-DEPTH for big/unknown windows', () => {
  it('an UNKNOWN window (nCtx undefined) gets the COMPLETE depth (no 3-line cap)', () => {
    const prompt = buildDigestSectionPrompt(input);
    expect(prompt).toContain('stay COMPLETE');
    expect(prompt).not.toContain('at most 3 lines each');
    expect(prompt).not.toContain('at most 8 lines per section');
  });

  it('a KNOWN big window (128000) gets the COMPLETE depth + the 24-line keep-everything rule', () => {
    const prompt = buildDigestSectionPrompt({ ...input, nCtx: 128000 });
    expect(prompt).toContain('stay COMPLETE');
    expect(prompt).toContain('at most 24 lines — keep every conclusion');
    expect(prompt).not.toContain('at most 3 lines each');
  });

  it('a KNOWN small window (16384, the leaf budget) keeps the terse cap', () => {
    const prompt = buildDigestSectionPrompt({ ...input, nCtx: 16384 });
    expect(prompt).toContain('at most 3 lines each');
    expect(prompt).not.toContain('stay COMPLETE');
  });

  it('FILES READ lists up to 24 files (was 12)', () => {
    const prompt = buildDigestSectionPrompt({ ...input, nCtx: 128000 });
    const line = prompt.split('\n').find((l) => l.startsWith('FILES READ:'));
    const listed = (line ?? '').split(', ').length;
    expect(listed).toBe(24);
  });

  it('the output budget is 2000 tokens (dot 8.7.15)', () => {
    expect(MAX_DIGEST_OUTPUT_TOKENS).toBe(2000);
  });
});