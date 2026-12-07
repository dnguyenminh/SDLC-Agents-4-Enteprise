/**
 * SA4E-445 PHẦN 11 (EE7..EE9) — the counter, the hash, the collapse, the
 * grounding, the digest parse, the transcript merge + the tool allowlist.
 *
 * The review that triggered this phase found 8 P1 groups on top of the 5 P0
 * groups (EE1..EE4, see `sa4e-445-uat-ee1-ee4.test.ts`). This file covers
 * the groups that decide whether the host measures, verifies and reports the
 * work honestly:
 *
 *   EE7 the streamed-token counter inflated by ~1.6× and a full-file read
 *       never produced a hash;
 *   EE8 a markdown rule cut the analysis tail and the fallback report
 *       contradicted itself;
 *   EE9 the conclusion grounding used raw paths (no traversal guard), the
 *       digest parse was order-dependent, the transcript merge dropped the
 *       images and `submit_finding` was inactive on the non-leaf workers.
 */
import { describe, it, expect } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { hashFileRange } from '../peer/evidence-ledger-hash.js';
import { sanitizeThinkingFallback } from '../peer/worker-thinking-fallback.js';
import { scopeSection } from '../session-host/fallback-coordinator-sections.js';
import { withMountedTools } from '../session-host/create-host-assembly.js';
import { parseCompactionSummary } from '../peer/models/compaction-summary.js';
import { mergeConsecutiveUserMessages } from '../transcript-compaction/turn-pruner-merge.js';
import { normalizePathKey, verifyConclusions } from '../peer/worker-conclusion-verify.js';
import { observeTextDelta, observeThinkingDelta } from '../session-host/repetitive-guard-events.js';
import { createGuardState } from '../session-host/repetitive-guard-state.js';
import { parseConclusionLine } from '../peer/models/worker-conclusion.js';
import { makeFixture, FIXTURE_FILE } from './helpers/sa4e-445-cc-fixtures.js';

// ── EE7 — the token counter ─────────────────────────────────────────────────

describe('SA4E-445 EE7 — the streamed tokens are counted once', () => {
  it('counts 100 one-char chunks as 25 tokens (not 100)', () => {
    const state = createGuardState(0);
    const ctx = { state } as never;
    for (let i = 0; i < 100; i++) {
      observeTextDelta(ctx, { assistantMessageEvent: { type: 'text_delta', delta: 'a' } });
    }
    expect(state.usedTokens).toBe(25);
  });

  it('counts the thinking deltas with the same rule', () => {
    const state = createGuardState(0);
    const ctx = { state } as never;
    for (let i = 0; i < 50; i++) {
      observeThinkingDelta(ctx, { assistantMessageEvent: { type: 'thinking_delta', delta: 'b' } });
    }
    expect(state.usedTokens).toBe(12);
  });
});

// ── EE7 — the ledger hash ───────────────────────────────────────────────────

describe('SA4E-445 EE7 — a full-file read produces a hash', () => {
  it('hashes the whole file when the range has no end line', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sa4e445-ee7-'));
    try {
      fs.writeFileSync(path.join(root, 'a.ts'), 'const a = 1;\nconst b = 2;\n', 'utf8');
      expect(hashFileRange(root, 'a.ts', { start: 1, end: 0 })).toBeTruthy();
      expect(hashFileRange(root, 'a.ts', { start: 1, end: 2 })).toBeTruthy();
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });
});

// ── EE8 — the repetition collapse + the honest report ───────────────────────

describe('SA4E-445 EE8 — a markdown rule is NOT a repetition collapse', () => {
  it('keeps the analysis that follows a markdown rule', () => {
    const text = 'Valid analysis before the rule.\n----------------------\nThe root cause is the missing guard.';
    const out = sanitizeThinkingFallback(text);
    expect(out).toContain('The root cause is the missing guard.');
  });
});

describe('SA4E-445 EE8 — the fallback report does not contradict itself', () => {
  it('prints the marker ONLY when there is no verified finding', () => {
    const index = [{
      kbId: 1, role: 'qa-agent', scope: 'src', round: 1, verifier: false,
      chars: 120, createdAt: new Date().toISOString(), error: 'boom',
    }];
    const without = scopeSection(index, false, false).join('\n');
    const withVerified = scopeSection(index, false, true).join('\n');
    expect(without).toContain('INSUFFICIENT VERIFIED DATA');
    expect(withVerified).not.toContain('INSUFFICIENT VERIFIED DATA');
  });
});

// ── EE9 — the grounding path ────────────────────────────────────────────────

describe('SA4E-445 EE9 — the conclusion grounding uses the normalized path', () => {
  it('normalizes the path shapes of the ledger', () => {
    expect(normalizePathKey('./src/a.ts')).toBe('src/a.ts');
    expect(normalizePathKey('src\\a.ts')).toBe('src/a.ts');
    expect(normalizePathKey('SRC/A.ts')).toBe('src/a.ts');
  });

  it('grounds a conclusion whose path shape differs from the ledger', () => {
    const fixture = makeFixture({ start: 1, end: 3 });
    try {
      const parsed = parseConclusionLine(`FINDING: ./${FIXTURE_FILE}:2 — the value is hard-coded`);
      const verdicts = verifyConclusions(fixture.sessionId, fixture.root, parsed ? [parsed] : []);
      expect(verdicts[0]?.grounded).toBe(true);
    } finally {
      fixture.cleanup();
    }
  });

  it('rejects a conclusion that escapes the workspace', () => {
    const fixture = makeFixture({ start: 1, end: 3 });
    try {
      const parsed = parseConclusionLine('FINDING: ../outside.ts:1 — the value is hard-coded');
      const verdicts = verifyConclusions(fixture.sessionId, fixture.root, parsed ? [parsed] : []);
      expect(verdicts[0]?.grounded).toBe(false);
      expect(verdicts[0]?.reason).toBe('file-missing');
    } finally {
      fixture.cleanup();
    }
  });
});

// ── EE9 — the order-independent digest parse ────────────────────────────────

describe('SA4E-445 EE9 — the digest parse does not depend on the order', () => {
  it('keeps the decisions when IMPORTANT CONTEXT comes first', () => {
    const reply = 'IMPORTANT CONTEXT:\n- the worker read src/a.ts\nDECISIONS:\n- the value is hard-coded';
    const parsed = parseCompactionSummary(reply);
    expect(parsed.decisions).toContain('the value is hard-coded');
    expect(parsed.context).toContain('the worker read src/a.ts');
  });
});

// ── EE9 — the transcript merge keeps the images ─────────────────────────────

describe('SA4E-445 EE9 — the transcript merge keeps the images', () => {
  it('keeps the image block of the follow-up message', () => {
    const messages = [
      { role: 'user', content: 'the anchor' },
      { role: 'user', content: [{ type: 'text', text: 'look at this' }, { type: 'image', data: 'xx' }] },
    ] as never[];
    const out = mergeConsecutiveUserMessages(messages);
    const blocks = (out[0] as { content?: unknown }).content as Array<{ type?: string; text?: string }>;
    expect(blocks.some((b) => b.type === 'image')).toBe(true);
    expect(blocks.map((b) => b.text ?? '').join(' ')).toContain('the anchor');
  });
});

// ── EE9 — the mounted host-owned tools are active ───────────────────────────

describe('SA4E-445 EE9 — the mounted host-owned tools are active', () => {
  it('enables submit_finding when it is mounted', () => {
    const allowlist = withMountedTools(['read_code_block'], [{ name: 'submit_finding' }]);
    expect(allowlist).toContain('submit_finding');
  });

  it('does NOT enable a tool that is not mounted', () => {
    expect(withMountedTools(['read_code_block'], [])).not.toContain('submit_finding');
  });
});
