/**
 * SA4E-454 dot 8.5 — Muc 1 + Muc 2: the REAL deep compaction.
 *
 * LIVE EVIDENCE (`dfbfb54d`, 12/12 qwen-text 32K): the SDK default settings
 * `{ reserveTokens: 16384, keepRecentTokens: 20000 }` auto-triggered at ~50%
 * and KEPT 20K recent ⇒ zero shrinkage; 9/11 workers were aborted at 35–58%
 * context and the placeholder digest (`- (what the user ultimately wants)`)
 * shipped as "content".
 */
import { describe, it, expect } from 'vitest';
import { usableFromNCtx, proportionalCompactionSettings, proportionalCompactionMaxOutputTokens } from '../../pi-agent/proportional-budget.js';
import { isCompactionTripFor } from '../peer/worker-compaction-trip.js';
import { parseCompactionSummary, isPlaceholderBullet } from '../peer/models/compaction-summary-parse.js';
import { postCheckSummary } from '../session-host/deep-compaction-extension.js';
import { buildDigestSectionPrompt } from '../peer/worker-compaction-digest-sections.js';

const USABLE_32K = usableFromNCtx(32768);

describe('SA4E-454 dot 8.5 Muc 1 — proportional compaction settings (80% high-water)', () => {
  it('32K: shouldCompact false at 11.4K & 20K, true at 23K; keepRecentTokens ~4.2K', () => {
    const { reserveTokens, keepRecentTokens } = proportionalCompactionSettings(32768, USABLE_32K);
    // the SDK triggers when tokensBefore >= nCtx - reserveTokens
    const threshold = 32768 - reserveTokens;
    expect(11400).toBeLessThan(threshold);
    expect(20000).toBeLessThan(threshold);
    expect(23000).toBeGreaterThanOrEqual(threshold);
    expect(threshold).toBeGreaterThanOrEqual(Math.floor(USABLE_32K * 0.80));
    expect(threshold).toBeLessThanOrEqual(Math.floor(USABLE_32K * 0.80) + 1);
    expect(keepRecentTokens).toBeGreaterThanOrEqual(4000);
    expect(keepRecentTokens).toBeLessThanOrEqual(4400);
  });

  it('128K: threshold ~92K, keepRecentTokens caps at 10K; maxOutputTokens clamps [800, 3.5K] (dot 8.6)', () => {
    const usable128 = usableFromNCtx(131072);
    const { reserveTokens, keepRecentTokens } = proportionalCompactionSettings(131072, usable128);
    expect(131072 - reserveTokens).toBeGreaterThanOrEqual(Math.floor(usable128 * 0.80));
    expect(keepRecentTokens).toBe(10000); // dot 8.6: the ceiling moved 12K → 10K
    expect(proportionalCompactionMaxOutputTokens(usable128)).toBe(3500); // dot 8.6: 4K → 3.5K
    expect(proportionalCompactionMaxOutputTokens(usableFromNCtx(16384))).toBeGreaterThanOrEqual(1000);
    expect(proportionalCompactionMaxOutputTokens(usableFromNCtx(16384))).toBeLessThanOrEqual(1300);
  });

  it('isCompactionTripFor: a cut turn at 11.4K/32.8K (37%) is NOT a compaction trip; 80%+ still is', () => {
    const cut = { stopReason: 'aborted' } as never;
    const ctx = { usedTokens: 11400, nCtx: 32768 };
    expect(isCompactionTripFor(cut, 'real thinking', ctx)).toBe(false);
    expect(isCompactionTripFor(cut, 'real thinking', { usedTokens: 22600, nCtx: 32768 })).toBe(true);
    // a REAL headroom trip is ALWAYS a compaction trip (the brake owns it)
    const headroom = { stopReason: 'batch-budget-reached', tripReason: 'TOKEN_HEADROOM_REACHED' } as never;
    expect(isCompactionTripFor(headroom, undefined, ctx)).toBe(true);
    // legacy contracts: no ctx / small window / small ctx keep HM1 byte-exact
    expect(isCompactionTripFor(cut, 'thinking')).toBe(true);
    expect(isCompactionTripFor(cut, 'thinking', { usedTokens: 1000, nCtx: 16384 })).toBe(true);
    expect(isCompactionTripFor(cut, undefined, ctx)).toBe(false);
  });
});

describe('SA4E-454 dot 8.5 Muc 2 — placeholder purge + the deep 7-section summary', () => {
  const PLACEHOLDERS = [
    'what the user ultimately wants', 'concrete next step', 'work already finished',
    'work in flight / current task', 'constraints the user stated: must / never',
    'choices made: decided / chose', 'file paths referenced', 'critical facts, errors, decisions',
  ];

  it('isPlaceholderBullet catches every echoed template; "(none)" survives', () => {
    for (const p of PLACEHOLDERS) {
      expect(isPlaceholderBullet(`- (${p})`), p).toBe(true);
      expect(isPlaceholderBullet(`(${p})`), p).toBe(true);
    }
    expect(isPlaceholderBullet('- (none)')).toBe(false);
    expect(isPlaceholderBullet('- backend/src/core.ts:10 — the real finding')).toBe(false);
    expect(isPlaceholderBullet('- (the cast is unsafe: `as Foo` at line 12)')).toBe(false);
  });

  it('parseCompactionSummary drops 100% of the echoed placeholders from every section', () => {
    const raw = [
      '## Objective', '- Verify the 3 reported defects against real source', '- (what the user ultimately wants)',
      '## Decisions', '- Trust the host-verified store only', '- (choices made: decided / chose)',
      '## Work State', '### Completed', '- (work already finished)', '### Active', '- reading checksum.ts', '### Blocked', '- (none)',
      '## Next Move', '- (concrete next step)', '- re-read ai-context-commands.ts:50',
      '## Relevant Files', '- ai-context-commands.ts',
      '## Important Context', '- the KB ids are stable across rounds', '- (file paths referenced)',
    ].join('\n');
    const parsed = parseCompactionSummary(raw);
    const flat = [...parsed.decisions, ...parsed.context, ...Object.values(parsed.sections).flat()];
    expect(flat.some((l) => isPlaceholderBullet(l))).toBe(false);
    expect(flat).toContain('Verify the 3 reported defects against real source');
    expect(flat).toContain('reading checksum.ts');
    expect(flat).toContain('(none)');
  });

  it('postCheckSummary purges placeholders and appends the REAL fileOps to Relevant Files', () => {
    const raw = [
      '## Objective', '- (what the user ultimately wants)', '- confirm F-01',
      '## Relevant Files', '- checksum.ts',
    ].join('\n');
    const out = postCheckSummary(raw, { fileOps: { read: new Set(['extension/src/checksum.ts']), edited: new Set() } });
    expect(out).not.toContain('(what the user ultimately wants)');
    expect(out).toContain('confirm F-01');
    expect(out).toContain('extension/src/checksum.ts');
  });

  it('the deep digest prompt (>16K) drops the 3-lines cap and FORBIDS placeholder echo', () => {
    const deep = buildDigestSectionPrompt({ thinking: 'x', nCtx: 32768 });
    expect(deep).not.toContain('at most 3 lines each');
    expect(deep).toContain('NEVER echo a placeholder');
    const small = buildDigestSectionPrompt({ thinking: 'x', nCtx: 16384 });
    expect(small).toContain('at most 3 lines each');
  });
});