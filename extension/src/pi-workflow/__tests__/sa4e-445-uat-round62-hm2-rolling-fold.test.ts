/**
 * SA4E-445 VÒNG 6.2 (HM2) — THE ROLLING FOLD REPLACES THE `slice(-12_000)`.
 *
 * THE DEFECT IT FIXES (measured on the live Temp-KB of the UAT window): the
 * digest prompt took `slice(-12_000)` of the accumulated thinking ⇒ the
 * worker `c103c407` (5 blocks / 18.352 chars) LOST ~55% of its reasoning and
 * the earlier turns of `ad301934` (3 blocks / 13.050 chars) were lost
 * COMPLETELY. The digest is the ONLY content that survives the eviction.
 *
 * THE RULES THIS SUITE PINS
 *   HM2-1 — the FAST PATH: a thinking that fits the cap pays for EXACTLY ONE
 *           LLM command (the digest — no fold pass);
 *   HM2-2 — an over-cap thinking is FOLDED (≥ 1 pass, 1 LLM command per pass);
 *   HM2-3 — the RATIO GUARD: a fold that does not compress is REJECTED ⇒ the
 *           deterministic heuristic takes over (fail-open);
 *   HM2-4 — the GROUNDING: a citation of a file the worker did NOT read is
 *           demoted to "Open questions — NOT verified";
 *   HM2-9 — the WHOLE history reaches the digest (the old cut is gone);
 *   HM2-10 — the digest prompt NEVER carries more than the final cap.
 *
 * (The BUDGET + the counters + the read-only collection live in the sibling
 * suite `...-hm2-rolling-fold-budget.test.ts` — one concern per file.)
 *
 * MUTATION PROOF: revert HM2 ⇒ this suite FAILS
 * (`documents/SA4E-445/evidence/tier1/mutation-proof-preuat-vong62-hm1-hm2-compaction.mjs`).
 */
import { describe, it, expect } from 'vitest';
import { foldThinking } from '../peer/worker-compaction-rolling-fold.js';
import { enforceGrounding } from '../peer/worker-compaction-fold-text.js';
import { buildCountedDigest } from '../peer/worker-compaction-digest.js';
import { buildDigestPrompt, MAX_DIGEST_INPUT_CHARS } from '../peer/worker-compaction-llm.js';
import {
  DIGEST_REPLY, isDigestPrompt, isFoldPrompt, recordingLlm, thinkingOf,
} from './sa4e-445-uat-round62-hm2-fixtures.js';

describe('SA4E-445 Vòng 6.2 (HM2) — the fast path', () => {
  it('(HM2-1) a thinking that fits the cap pays for EXACTLY ONE LLM command', async () => {
    const { llm, calls } = recordingLlm(() => DIGEST_REPLY);
    const fold = await foldThinking({ llm, thinking: thinkingOf(500) });
    expect(fold.passes).toBe(0);
    expect(fold.failed).toBe(false);
    const state: { compactionLlmCalls?: number } = {};
    await buildCountedDigest(llm, { thinking: thinkingOf(500) }, state);
    expect(calls).toHaveLength(1);
    expect(state.compactionLlmCalls).toBe(1);
  });

  it('(HM2-2) an over-cap thinking is FOLDED (one LLM command per pass)', async () => {
    // SA4E-445 Vòng 6.2 (HM2): the fast path is measured in TOKENS ⇒ an
    // over-cap thinking is one that exceeds the chunk budget of the REAL
    // window. SA4E-445 Vòng 6.2.1: the fold now STOPS EARLY when the summary
    // + the pending already fit ONE chunk ⇒ a 40.000-char thinking (11.429
    // tokens) needs only ONE pass ⇒ the input grew to 75.000 chars (21.429
    // tokens ⇒ 3 chunks ⇒ ≥ 2 passes) to keep the meaning of the test.
    const { llm, calls } = recordingLlm((prompt) => (
      isFoldPrompt(prompt) ? '- the folded conclusion' : DIGEST_REPLY
    ));
    const fold = await foldThinking({ llm, thinking: thinkingOf(75_000), nCtx: 16384 });
    expect(fold.passes).toBeGreaterThanOrEqual(2);
    expect(fold.failed).toBe(false);
    expect(calls).toHaveLength(fold.passes);
    expect(calls[0]!.disableThinking).toBe(true);
  });
});

describe('SA4E-445 Vòng 6.2 (HM2) — the ratio guard', () => {
  // SA4E-445 Vòng 6.2.1: this test runs on the DEFAULT timeout (5.000 ms).
  // The local override that used to sit here (20.000 ms) was a WORKAROUND
  // for the O(n²) backtracking of the citation regex (the 40.000-char reply
  // without a dot made ONE scan cost ~1,45 s). The regex is now bounded
  // ({1,260} in worker-compaction-fold-text.ts) ⇒ the test takes ~86 ms
  // standalone (it needed 3.565 s before) ⇒ the workaround is GONE and the
  // default budget of the suite applies again.
  it('(HM2-3) a fold that does NOT compress is REJECTED (the heuristic takes over)', async () => {
    const { llm, calls } = recordingLlm((prompt) => (
      isFoldPrompt(prompt) ? 'x'.repeat(40_000) : DIGEST_REPLY
    ));
    const fold = await foldThinking({ llm, thinking: thinkingOf(40_000), nCtx: 16384 });
    expect(fold.failed).toBe(true);
    const state: { compactionLlmCalls?: number } = {};
    const digest = await buildCountedDigest(llm, { thinking: thinkingOf(40_000), nCtx: 16384 }, state);
    expect(digest.source).toBe('heuristic');
    // The fold failed ⇒ the digest LLM command was NEVER issued (the
    // deterministic heuristic carries the trip instead).
    expect(calls.filter((c) => isDigestPrompt(c.prompt))).toHaveLength(0);
  });
});

describe('SA4E-445 Vòng 6.2 (HM2) — the anti-hallucination grounding', () => {
  it('(HM2-4) a citation of an UNVERIFIED file is demoted to the open questions', () => {
    const folded = [
      '- src/a.ts:12 the null deref is real',
      '- src/ghost.ts:99 the worker invented this file',
    ].join('\n');
    const grounded = enforceGrounding(folded, ['src/a.ts']);
    expect(grounded).toContain('Open questions — NOT verified');
    expect(grounded).toContain('- src/ghost.ts:99 the worker invented this file');
    expect(grounded.indexOf('src/a.ts:12')).toBeLessThan(grounded.indexOf('Open questions'));
  });

  it('(HM2-4b) the fold applies the grounding to the model reply', async () => {
    const { llm } = recordingLlm((prompt) => (
      isFoldPrompt(prompt) ? '- src/ghost.ts:99 invented\n- src/a.ts:12 verified' : DIGEST_REPLY
    ));
    const fold = await foldThinking({ llm, thinking: thinkingOf(40_000), nCtx: 16384, files: ['src/a.ts'] });
    expect(fold.text).toContain('Open questions — NOT verified');
    expect(fold.text).toContain('src/ghost.ts:99');
  });
});

describe('SA4E-445 Vòng 6.2 (HM2) — the whole history reaches the digest', () => {
  it('(HM2-9) the OLDEST block reaches the digest (the old cut is gone)', async () => {
    const oldest = `OLDEST-MARKER-ALPHA ${'x'.repeat(7000)}`;
    const newest = `MIDDLE-MARKER-BETA ${'y'.repeat(7000)}`;
    const { llm, calls } = recordingLlm((prompt) => (
      isFoldPrompt(prompt) ? '- OLDEST-MARKER-ALPHA was verified' : DIGEST_REPLY
    ));
    await buildCountedDigest(llm, { thinkingBlocks: [oldest], thinking: newest }, {});
    const digestCall = calls.find((c) => isDigestPrompt(c.prompt));
    expect(digestCall?.prompt).toContain('OLDEST-MARKER-ALPHA');
  });

  it('(HM2-10) the digest prompt NEVER carries more than the final cap', () => {
    const prompt = buildDigestPrompt({ thinking: 'x'.repeat(50_000) });
    const reasoning = prompt.split('REASONING:')[1]?.split('\n\nReply with EXACTLY')[0] ?? '';
    expect(reasoning.trim().length).toBeLessThanOrEqual(MAX_DIGEST_INPUT_CHARS);
  });
});
