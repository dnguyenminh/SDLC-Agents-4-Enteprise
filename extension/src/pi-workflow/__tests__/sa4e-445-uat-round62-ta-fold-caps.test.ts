/**
 * SA4E-445 VÒNG 6.2 (TA fix F1 + F2 + F8) — THE FOLD OUTPUT FITS THE BUDGET
 * AND THE SUMMARY ALWAYS SURVIVES.
 *
 * THE DEFECTS THEY FIX (measured by the SM on the live run):
 *   - F1 — the fold output was `pending + "\n\n" + summary` with NO cap ⇒ the
 *     digest prompt cut it (`slice(-cap)`) ⇒ the OLDEST compressed history
 *     (the head of the summary) could be LOST;
 *   - F2 — the fast path was measured in CHARS (12.000) ⇒ a thinking of
 *     20.000 chars (5.714 tokens — it DOES fit the 9.738-token chunk budget
 *     of a 16.384-token window) was FOLDED for nothing (one wasted LLM call
 *     + the risk of the ratio guard rejecting it).
 *
 * THE RULES THIS SUITE PINS
 *   F2-1  — the fast path is measured in TOKENS (20.000 chars + nCtx=16.384 ⇒
 *           0 folds, EXACTLY ONE LLM command);
 *   F2-2  — the fast path NEVER needs the `slice()` of the digest prompt;
 *   F1-1  — the fold output NEVER exceeds the digest cap;
 *   F1-2  — the summary (the compressed OLD history) SURVIVES a deadline cut
 *           and the prompt keeps the WHOLE text (nothing is lost);
 *   F8-1  — a fold that returns a LARGER output is REJECTED (the ratio guard)
 *           ⇒ the heuristic takes over and NO digest call is issued;
 *   F8-2  — a fold that THROWS at the second chunk fails OPEN (no hang, the
 *           ORIGINAL text is kept, no digest call, < 1 s).
 *
 * (The helpers are the SHARED fixtures of the round 6.2 — no duplicated one.)
 */
import { describe, it, expect, vi } from 'vitest';
import { foldThinking } from '../peer/worker-compaction-rolling-fold.js';
import { buildCountedDigest } from '../peer/worker-compaction-digest.js';
import { buildDigestPrompt } from '../peer/worker-compaction-llm.js';
import { digestCapChars } from '../peer/worker-compaction-fold-budget.js';
import {
  DIGEST_REPLY, isDigestPrompt, isFoldPrompt, recordingLlm, thinkingOf,
} from './sa4e-445-uat-round62-hm2-fixtures.js';

/** The REAL context window of the live worker (the budget is derived from it). */
const N_CTX = 16384;
/** The window of a small model (the chunk budget is 1.024 tokens there). */
const SMALL_CTX = 4096;

/** A fold reply of ONE line (the folded conclusion). */
const FOLD_REPLY = '- the folded conclusion';

describe('SA4E-445 Vòng 6.2 (TA fix F2) — the fast path is measured in TOKENS', () => {
  it('(F2-1) a thinking that fits the TOKEN budget pays for EXACTLY ONE LLM command', async () => {
    const { llm, calls } = recordingLlm(() => DIGEST_REPLY);
    const fold = await foldThinking({ llm, thinking: thinkingOf(20_000), nCtx: N_CTX });
    expect(fold.passes).toBe(0);
    expect(fold.failed).toBe(false);
    const state: { compactionLlmCalls?: number } = {};
    await buildCountedDigest(llm, { thinking: thinkingOf(20_000), nCtx: N_CTX }, state);
    expect(calls).toHaveLength(1);
    expect(state.compactionLlmCalls).toBe(1);
  });

  it('(F2-2) the fast path NEVER needs the slice of the digest prompt', () => {
    const text = thinkingOf(20_000);
    const prompt = buildDigestPrompt({ thinking: text, nCtx: N_CTX });
    expect(prompt).toContain(text);
  });
});

describe('SA4E-445 Vòng 6.2 (TA fix F1) — the fold output fits the cap AND keeps the summary', () => {
  it('(F1-1) the fold output NEVER exceeds the digest cap', async () => {
    const { llm } = recordingLlm((prompt) => (isFoldPrompt(prompt) ? FOLD_REPLY : DIGEST_REPLY));
    const fold = await foldThinking({ llm, thinking: thinkingOf(40_000), nCtx: N_CTX });
    expect(fold.text.length).toBeLessThanOrEqual(digestCapChars(N_CTX));
  });

  it('(F1-2) the summary SURVIVES a deadline cut (and the prompt keeps the whole text)', async () => {
    const now = vi.spyOn(Date, 'now');
    now.mockReturnValueOnce(1_000_000).mockReturnValueOnce(1_000_000).mockReturnValue(1_100_000);
    const { llm } = recordingLlm((prompt) => (
      isFoldPrompt(prompt) ? '- SUMMARY-MARKER the compressed old history' : DIGEST_REPLY
    ));
    const fold = await foldThinking({ llm, thinking: thinkingOf(40_000), nCtx: N_CTX });
    now.mockRestore();
    expect(fold.text).toContain('SUMMARY-MARKER');
    expect(fold.text.length).toBeLessThanOrEqual(digestCapChars(N_CTX));
    expect(buildDigestPrompt({ thinking: fold.text, nCtx: N_CTX })).toContain(fold.text);
  });
});

describe('SA4E-445 Vòng 6.2 (TA fix F8) — the fail-open paths of the fold', () => {
  it('(F8-1) a fold that returns a LARGER output is REJECTED (the heuristic takes over)', async () => {
    const { llm, calls } = recordingLlm((prompt) => (
      isFoldPrompt(prompt) ? 'x'.repeat(20_000) : DIGEST_REPLY
    ));
    const fold = await foldThinking({ llm, thinking: thinkingOf(40_000), nCtx: SMALL_CTX });
    expect(fold.failed).toBe(true);
    const state: { compactionLlmCalls?: number } = {};
    const digest = await buildCountedDigest(llm, { thinking: thinkingOf(40_000), nCtx: SMALL_CTX }, state);
    expect(digest.source).toBe('heuristic');
    expect(calls.filter((c) => isDigestPrompt(c.prompt))).toHaveLength(0);
  });

  it('(F8-2) a fold that THROWS at the second chunk fails OPEN (the raw text is kept)', async () => {
    const { llm, calls } = recordingLlm((prompt, index) => {
      if (index === 1) throw new Error('llm down');
      return isFoldPrompt(prompt) ? FOLD_REPLY : DIGEST_REPLY;
    });
    const started = Date.now();
    // SA4E-445 Vòng 6.2.1: the fold stops early ⇒ a 40.000-char thinking has
    // only ONE chunk ⇒ the input grew to 75.000 chars (the second chunk
    // exists ⇒ the second call throws).
    const fold = await foldThinking({ llm, thinking: thinkingOf(75_000), nCtx: N_CTX });
    const elapsed = Date.now() - started;
    expect(fold.failed).toBe(true);
    expect(fold.text).toBe(thinkingOf(75_000).trim());
    expect(elapsed).toBeLessThan(1000);
    expect(calls.filter((c) => isDigestPrompt(c.prompt))).toHaveLength(0);
  });
});
