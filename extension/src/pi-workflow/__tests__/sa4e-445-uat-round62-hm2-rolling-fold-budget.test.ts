/**
 * SA4E-445 VÒNG 6.2 (HM2) — THE BUDGET + THE COUNTERS + THE READ-ONLY COLLECTION.
 *
 * THE RULES THIS SUITE PINS
 *   HM2-5 — the BUDGET is overflow-safe (derived from the REAL `nCtx`; the
 *           prompt shell + the answer reserve are subtracted);
 *   HM2-5b — every chunk the fold sent fits the derived budget;
 *   HM2-6 — the split NEVER yields an empty head (the fold always progresses);
 *   HM2-7 — the Temp-KB collection is READ-ONLY (the store is not cleared);
 *   HM2-8 — the counters (`compactionLlmCalls` + `totalCompactionMs`) are kept.
 *
 * (The fold core lives in the sibling suite `...-hm2-rolling-fold.test.ts` —
 * one concern per file.)
 *
 * MUTATION PROOF: revert HM2 ⇒ this suite FAILS
 * (`documents/SA4E-445/evidence/tier1/mutation-proof-preuat-vong62-hm1-hm2-compaction.mjs`).
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { foldThinking } from '../peer/worker-compaction-rolling-fold.js';
import {
  COMPACT_CONTEXT_RESERVE_RATIO, COMPACT_OUTPUT_RESERVE, COMPACT_PROMPT_OVERHEAD,
  compactBudget, splitAtLastCompleteSentence,
} from '../peer/worker-compaction-fold-budget.js';
import { collectThinkingBlocks } from '../peer/worker-compaction-fold-text.js';
import { buildCountedDigest } from '../peer/worker-compaction-digest.js';
import { clearTempKbStore, getOrCreateTempKbStore } from '../session-host/temp-kb-compaction-store.js';
import {
  DIGEST_REPLY, chunkOf, isFoldPrompt, recordingLlm, thinkingOf,
} from './sa4e-445-uat-round62-hm2-fixtures.js';

let root = '';
const SESSION = 'sa4e-445-r62-hm2';

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'sa4e445-r62-hm2-'));
  clearTempKbStore(SESSION);
});
afterEach(() => {
  clearTempKbStore(SESSION);
  try { fs.rmSync(root, { recursive: true, force: true }); } catch { /* best-effort */ }
});

describe('SA4E-445 Vòng 6.2 (HM2) — the overflow-safe budget', () => {
  it('(HM2-5) the chunk budget is derived from the REAL context window', () => {
    const small = compactBudget(2048);
    const big = compactBudget(131072);
    expect(small.safeInputTokens).toBeGreaterThan(0);
    expect(small.chunkTokenLimit).toBeGreaterThanOrEqual(1024);
    expect(big.chunkTokenLimit).toBeGreaterThan(small.chunkTokenLimit);
    expect(small.chunkCharLimit).toBeLessThanOrEqual(small.chunkTokenLimit * 3.5);
    // The budget reserves the prompt shell + the answer ⇒ it is NEVER the
    // whole window (the overflow of the session needs its share too).
    expect(big.safeInputTokens).toBe(
      Math.floor(131072 * (1 - COMPACT_CONTEXT_RESERVE_RATIO))
      - COMPACT_PROMPT_OVERHEAD - COMPACT_OUTPUT_RESERVE,
    );
  });

  it('(HM2-5b) every chunk the fold sent fits the derived budget', async () => {
    const { llm, calls } = recordingLlm((prompt) => (
      isFoldPrompt(prompt) ? '- the folded conclusion' : DIGEST_REPLY
    ));
    const budget = compactBudget(16384);
    // SA4E-445 Vòng 6.2.1: the fold STOPS EARLY when the summary + the
    // pending already fit ONE chunk ⇒ a 40.000-char thinking needs only ONE
    // pass ⇒ the input grew to 75.000 chars to keep the ≥ 2 passes meaning.
    const fold = await foldThinking({ llm, thinking: thinkingOf(75_000), nCtx: 16384 });
    expect(fold.passes).toBeGreaterThanOrEqual(2);
    for (const call of calls) expect(chunkOf(call.prompt).length).toBeLessThanOrEqual(budget.chunkCharLimit);
  });
});

describe('SA4E-445 Vòng 6.2 (HM2) — the split always progresses', () => {
  it('(HM2-6) the head is NEVER empty (even without a sentence boundary)', () => {
    const split = splitAtLastCompleteSentence('x'.repeat(5000), 1000);
    expect(split.head.length).toBeGreaterThan(0);
    expect(split.head.length + split.tail.length).toBe(5000);
    expect(splitAtLastCompleteSentence('a. b. c.', 1000).head).toBe('a. b. c.');
  });
});

describe('SA4E-445 Vòng 6.2 (HM2) — the Temp-KB collection is READ-ONLY', () => {
  it('(HM2-7) the blocks are READ (the store is neither cleared nor written)', () => {
    const store = getOrCreateTempKbStore(SESSION, root);
    for (let i = 0; i < 3; i++) {
      store.offload({
        sessionId: SESSION, workspaceRoot: root, sourceKey: `t-${i}`, kind: 'thinking',
        turnIndex: i, rawContent: `block ${i}`, digest: `fact ${i}`,
        fileLineRefs: [], verifiedFacts: [], deadEnds: [],
      });
    }
    const blocks = collectThinkingBlocks(SESSION, root);
    expect(blocks).toEqual(['block 0', 'block 1', 'block 2']);
    expect(store.getEntries('thinking')).toHaveLength(3);
    const file = path.join(root, '.code-intel', 'sessions', SESSION, 'temp-kb-compaction.json');
    expect(JSON.parse(fs.readFileSync(file, 'utf8')).entries).toHaveLength(3);
  });
});

describe('SA4E-445 Vòng 6.2 (HM2) — the counters', () => {
  it('(HM2-8) the counters are kept on the state', async () => {
    const { llm } = recordingLlm((prompt) => (
      isFoldPrompt(prompt) ? '- the folded conclusion' : DIGEST_REPLY
    ));
    // SA4E-445 Vòng 6.2 (TA fix F2): the fast path is measured in TOKENS ⇒
    // an over-cap thinking is one that exceeds the chunk budget of the REAL
    // window. SA4E-445 Vòng 6.2.1: the fold stops early ⇒ 75.000 chars
    // (21.429 tokens ⇒ 2 fold passes + the digest call = 3 calls).
    const state: { compactionLlmCalls?: number; totalCompactionMs?: number } = {};
    await buildCountedDigest(llm, { thinking: thinkingOf(75_000), nCtx: 16384 }, state);
    expect(state.compactionLlmCalls).toBe(3);
    expect(state.totalCompactionMs).toBeGreaterThanOrEqual(0);
  });
});
