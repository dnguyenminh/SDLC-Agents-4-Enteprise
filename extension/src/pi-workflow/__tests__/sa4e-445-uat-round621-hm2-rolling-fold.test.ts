/**
 * SA4E-445 Vòng 6.2 (HM2) — THE ROLLING FOLD MUST NOT THROW ITSELF AWAY.
 *
 * THE DEFECTS IT FIXES (measured by the SM on the live run):
 *   - the fold ran ONE EXTRA pass for a short tail (1.932 chars) and the
 *     ratio guard REJECTED it (the reply was 1.781 chars ⇒ 509 tokens, but
 *     the guard compared it with the 552 tokens of the TAIL alone ⇒
 *     509 >= 552 × 0.75 ⇒ the WHOLE fold was thrown away ⇒ the digest fell
 *     back to the heuristic);
 *   - the split cut a CITATION in half (`...ExpressionAstBuilder.` +
 *     `ts:126 ...`);
 *   - a second fold pass DUPLICATED the "Open questions — NOT verified"
 *     header and doubled the bullets (`- - Saw fake.ts:10 bug.`).
 *
 * THE RULES THIS SUITE PINS
 *   HM2-11 — 36.000 chars ⇒ ONE pass, `failed === false` (the fold survives);
 *   HM2-12 — 75.000 chars ⇒ ≥ 2 passes, `failed === false`;
 *   HM2-13 — the ratio guard compares the reply with the WHOLE input
 *            (the running summary + the chunk);
 *   HM2-14 — the split NEVER cuts a citation in half;
 *   HM2-15 — the grounding emits ONE header and never `- - `.
 */
import { describe, it, expect } from 'vitest';
import { foldThinking } from '../peer/worker-compaction-rolling-fold.js';
import { buildFoldPrompt, enforceGrounding } from '../peer/worker-compaction-fold-text.js';
import { splitAtLastCompleteSentence } from '../peer/worker-compaction-fold-budget.js';
import {
  DIGEST_REPLY, chunkOf, isFoldPrompt, recordingLlm, summaryOf, thinkingOf,
} from './sa4e-445-uat-round62-hm2-fixtures.js';

/** The header of the demoted (unverified) lines of a folded text. */
const OPEN_QUESTIONS = 'Open questions — NOT verified';

/** The context window of the live worker (the budget is derived from it). */
const N_CTX = 16384;

/** How many times `needle` occurs in `text`. */
function countOf(text: string, needle: string): number {
  return text.split(needle).length - 1;
}

describe('SA4E-445 vòng 6.2 HM2 — the fold survives its own tail', () => {
  it('(HM2-11) 36.000 chars ⇒ ONE pass and NO failure', async () => {
    const { llm } = recordingLlm((prompt) => (
      isFoldPrompt(prompt) ? '- the folded conclusion of the chunk' : DIGEST_REPLY
    ));
    const fold = await foldThinking({ llm, thinking: thinkingOf(36_000), nCtx: N_CTX });
    expect(fold.passes).toBe(1);
    expect(fold.failed).toBe(false);
  });

  it('(HM2-12) 75.000 chars ⇒ AT LEAST 2 passes and NO failure', async () => {
    const { llm } = recordingLlm((prompt) => (
      isFoldPrompt(prompt) ? '- the folded conclusion of the chunk' : DIGEST_REPLY
    ));
    const fold = await foldThinking({ llm, thinking: thinkingOf(75_000), nCtx: N_CTX });
    expect(fold.passes).toBeGreaterThanOrEqual(2);
    expect(fold.failed).toBe(false);
  });
});

describe('SA4E-445 vòng 6.2 HM2 — the ratio guard uses the WHOLE input', () => {
  it('(HM2-13) a reply bigger than the chunk but smaller than the input is KEPT', async () => {
    // The first pass leaves a 17.000-char summary; the second chunk is then
    // ~17.083 chars ⇒ the reply (17.000 chars) is BIGGER than the chunk but
    // SMALLER than (summary + chunk) × 0.75 ⇒ it MUST be accepted.
    const { llm } = recordingLlm((prompt) => (
      isFoldPrompt(prompt) ? 'y'.repeat(17_000) : DIGEST_REPLY
    ));
    const fold = await foldThinking({ llm, thinking: thinkingOf(75_000), nCtx: N_CTX });
    expect(fold.failed).toBe(false);
    expect(fold.passes).toBeGreaterThanOrEqual(2);
  });

  it('(HM2-13b) a reply that does NOT compress at all is still REJECTED', async () => {
    const { llm } = recordingLlm((prompt) => (
      isFoldPrompt(prompt) ? 'z'.repeat(40_000) : DIGEST_REPLY
    ));
    const fold = await foldThinking({ llm, thinking: thinkingOf(36_000), nCtx: N_CTX });
    expect(fold.failed).toBe(true);
  });
});

describe('SA4E-445 vòng 6.2 HM2 — the split never cuts a citation', () => {
  it('(HM2-14) the head keeps the WHOLE citation', () => {
    const citation = 'backend/src/modules/pega/expression/ExpressionAstBuilder.ts:126';
    const text = `see ${citation} and more text here`;
    const split = splitAtLastCompleteSentence(text, 4 + citation.length);
    expect(split.head).toBe(`see ${citation}`);
    expect(split.tail).toBe(' and more text here');
  });

  it('(HM2-14b) a window that ENDS with a sentence mark is still cut there', () => {
    const split = splitAtLastCompleteSentence('alpha. beta. gamma', 12);
    expect(split.head).toBe('alpha. beta.');
    expect(split.tail).toBe(' gamma');
  });
});

describe('SA4E-445 vòng 6.2 HM2 — the grounding emits ONE header', () => {
  it('(HM2-15) two passes keep ONE header and never `- - `', () => {
    const reply = [
      OPEN_QUESTIONS,
      '- Saw fake.ts:10 bug.',
      '- src/ghost.ts:11 other bug.',
    ].join('\n');
    const once = enforceGrounding(reply, ['src/a.ts']);
    const twice = enforceGrounding(once, ['src/a.ts']);
    expect(countOf(twice, OPEN_QUESTIONS)).toBe(1);
    expect(twice).not.toContain('- - ');
    expect(twice).toContain('- Saw fake.ts:10 bug.');
  });
});

describe('SA4E-445 vòng 6.2 HM2 — the chunk leaves the room of the summary', () => {
  it('(HM2-16) the SECOND chunk is smaller than the budget (the summary takes room)', async () => {
    const { llm, calls } = recordingLlm((prompt) => (
      isFoldPrompt(prompt) ? 'y'.repeat(17_000) : DIGEST_REPLY
    ));
    const fold = await foldThinking({ llm, thinking: thinkingOf(75_000), nCtx: N_CTX });
    expect(fold.passes).toBeGreaterThanOrEqual(2);
    const second = calls.filter((c) => isFoldPrompt(c.prompt))[1]!;
    const summary = summaryOf(second.prompt);
    expect(summary.length).toBeGreaterThan(1_000);
    expect(chunkOf(second.prompt).length).toBeLessThanOrEqual(34_083 - summary.length);
  });

  it('(HM2-17) the fold prompt lists AT MOST 12 files', () => {
    const files = Array.from({ length: 20 }, (_, i) => `src/file-${i + 1}.ts`);
    const prompt = buildFoldPrompt(undefined, 'the chunk', files);
    expect(prompt).toContain('src/file-12.ts');
    expect(prompt).not.toContain('src/file-13.ts');
  });
});
