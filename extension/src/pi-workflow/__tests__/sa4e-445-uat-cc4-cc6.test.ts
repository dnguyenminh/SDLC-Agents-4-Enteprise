/**
 * SA4E-445 — PHẦN 9, `CC4..CC6` — the LLM-BASED compaction digest.
 *
 * RUN-LOG #43/#44 (2026-11-21) — the user's requirement: the compaction is
 * LLM-based, structured, and fails open to a heuristic.
 *
 * LIVE EVIDENCE (session `72211979`, tab `4072cc67` — the REAL block):
 *   the `Decisions` section was `thinking.trim().slice(0, 200)` — the OPENING
 *   PREAMBLE ("Let me start by exploring my scope…"), cut mid-word at `- e`.
 *   The analysis (9.358 chars) sat in the MIDDLE of the buffer and was lost,
 *   so the worker re-derived the code from memory and then asked to re-read a
 *   file whose content had been evicted.
 */
import { describe, it, expect, vi } from 'vitest';
import {
  buildDigestPrompt, summarizeWithLlm, MAX_DIGEST_INPUT_CHARS,
} from '../peer/worker-compaction-llm.js';
import { heuristicSummary, splitSentences } from '../peer/worker-compaction-heuristic.js';
import { buildCompactionDigest, cacheDigest, cachedDigest } from '../peer/worker-compaction-digest.js';
import { parseCompactionSummary } from '../peer/models/compaction-summary.js';
import { hasRawToolCallXml, stripRawToolCallXml } from '../peer/worker-raw-tool-call.js';

/** The thinking of the live worker (the preamble + the REAL analysis). */
const LIVE_THINKING = [
  'Let me start by exploring my scope. I have pre-fetched module context for three files:',
  'WaitForText.ts, WaitUntilWorkbenchReady.ts and withWorkbench.ts.',
  'The WaitForText timeout path has no test anywhere in e2e/src, which is a coverage gap.',
  'WaitUntilWorkbenchReady.ts calls isDisplayed() on an element that may not exist,',
  'so the helper waits the full 30 seconds and then throws a generic timeout error — a flakiness risk.',
].join('\n');

describe('SA4E-445 CC4 — the LLM digest (the primary source)', () => {
  it('asks for the TWO structured sections and nothing else', () => {
    const prompt = buildDigestPrompt({ thinking: LIVE_THINKING, task: 'qa review', toolCalls: 7 });
    expect(prompt).toContain('DECISIONS:');
    expect(prompt).toContain('IMPORTANT CONTEXT:');
    expect(prompt).toContain('qa review');
    expect(prompt).toContain(LIVE_THINKING.slice(0, 40));
  });

  it('bounds the thinking it sends (the prompt stays small)', () => {
    const prompt = buildDigestPrompt({ thinking: 'x'.repeat(MAX_DIGEST_INPUT_CHARS * 2) });
    // The instruction template grew (dot 8.5 digest prompt); bound the THINKING, not the template.
    const template = buildDigestPrompt({ thinking: '' }).length;
    expect(prompt.length).toBeLessThan(template + MAX_DIGEST_INPUT_CHARS + 200);
  });

  it('parses the model reply into the two sections', () => {
    const parsed = parseCompactionSummary([
      'DECISIONS:',
      '- WaitForText.ts:23 has no test (coverage gap)',
      '- the isDisplayed() check burns 30s before failing',
      'IMPORTANT CONTEXT:',
      '- WaitUntilWorkbenchReady.ts:19-25 waits the full timeout',
    ].join('\n'));
    expect(parsed.decisions).toHaveLength(2);
    expect(parsed.context).toHaveLength(1);
    expect(parsed.context[0]).toContain('WaitUntilWorkbenchReady.ts');
  });

  it('uses the model reply as the digest', async () => {
    const llm = { chat: vi.fn(async () => 'DECISIONS:\n- the coverage gap at WaitForText.ts:23') };
    const digest = await summarizeWithLlm(llm, { thinking: LIVE_THINKING });
    expect(digest?.source).toBe('llm');
    expect(digest?.decisions[0]).toContain('WaitForText.ts:23');
    expect(llm.chat).toHaveBeenCalledTimes(1);
  });

  it('FAILS OPEN when the model errors (the heuristic takes over)', async () => {
    const llm = { chat: vi.fn(async () => { throw new Error('provider down'); }) };
    const digest = await summarizeWithLlm(llm, { thinking: LIVE_THINKING });
    expect(digest).toBeUndefined();
  });

  it('FAILS OPEN when there is no model at all', async () => {
    expect(await summarizeWithLlm(undefined, { thinking: LIVE_THINKING })).toBeUndefined();
  });

  it('FAILS OPEN when the model answers nothing', async () => {
    const llm = { chat: vi.fn(async () => '') };
    expect(await summarizeWithLlm(llm, { thinking: LIVE_THINKING })).toBeUndefined();
  });
});

describe('SA4E-445 CC5 — the heuristic digest (the fail-open path)', () => {
  it('picks the CONCLUSION sentences, never the preamble', () => {
    const digest = heuristicSummary(LIVE_THINKING);
    expect(digest.source).toBe('heuristic');
    expect(digest.decisions.length).toBeGreaterThan(0);
    expect(digest.decisions.join(' ')).not.toContain('Let me start by exploring my scope');
    expect(digest.decisions.join(' ')).toContain('coverage gap');
  });

  it('never cuts a sentence in half', () => {
    const sentences = splitSentences(LIVE_THINKING);
    expect(sentences.every((s) => s.trim().length > 0)).toBe(true);
    expect(sentences.join(' ')).not.toContain('  ');
  });

  it('drops the RAW CODE fragments (the R1 defect — code is never a fact)', () => {
    const digest = heuristicSummary('const safe = true; function error() { return null; }');
    expect(digest.decisions).toHaveLength(0);
  });

  it('carries the citations of the thinking as the context', () => {
    const digest = heuristicSummary('the timeout lives in WaitUntilWorkbenchReady.ts:19 and never returns');
    expect(digest.context.join(' ')).toContain('WaitUntilWorkbenchReady.ts:19');
  });
});

describe('SA4E-445 CC4 — the digest orchestrator (LLM → heuristic)', () => {
  it('prefers the LLM digest', async () => {
    const llm = { chat: vi.fn(async () => 'DECISIONS:\n- the LLM conclusion') };
    const digest = await buildCompactionDigest(llm, { thinking: LIVE_THINKING });
    expect(digest.source).toBe('llm');
    expect(digest.decisions[0]).toContain('LLM conclusion');
  });

  it('falls back to the heuristic when the LLM fails', async () => {
    const llm = { chat: vi.fn(async () => { throw new Error('down'); }) };
    const digest = await buildCompactionDigest(llm, { thinking: LIVE_THINKING });
    expect(digest.source).toBe('heuristic');
    expect(digest.decisions.length).toBeGreaterThan(0);
  });

  it('CACHES the digest per trip (the worker pays for ONE call)', async () => {
    const llm = { chat: vi.fn(async () => 'DECISIONS:\n- cached') };
    const state: { compactionSummary?: never; compactionSummaryTrip?: number } = {};
    const first = await buildCompactionDigest(llm, { thinking: LIVE_THINKING });
    cacheDigest(state, 1, first);
    expect(cachedDigest(state, 1)).toBe(first);
    expect(cachedDigest(state, 2)).toBeUndefined();
    expect(llm.chat).toHaveBeenCalledTimes(1);
  });
});

describe('SA4E-445 CC6 — the raw tool-call XML is never a report', () => {
  it('detects the raw XML the model emits without a schema', () => {
    const xml = '<tool_call>\n<function=read_code_block>...</function>\n</tool_call>';
    expect(hasRawToolCallXml(xml)).toBe(true);
    expect(hasRawToolCallXml('a normal report with e2e/src/a.ts:12')).toBe(false);
  });

  it('strips the XML out of the reply', () => {
    const xml = 'I need to re-read withWorkbench.ts.\n<tool_call>\n<function=read_code_block>...</function>\n</tool_call>';
    expect(stripRawToolCallXml(xml)).not.toContain('<tool_call>');
    expect(stripRawToolCallXml(xml)).toContain('withWorkbench.ts');
  });
});
