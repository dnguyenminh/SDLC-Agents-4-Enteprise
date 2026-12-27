/**
 * CHAT-LOOP-CONT — pure builders for the stream-loop auto-continuation.
 * Contract (user decision): on a detected stream loop the system does NOT stop
 * silently — it aborts the degenerate generation and creates ONE fresh
 * continuation message anchored on the model's own last coherent reasoning.
 */
import { describe, it, expect } from 'vitest';
import {
  buildLoopContinuationPrompt,
  buildLoopNoticeText,
  normalizeStreamLoopMaxContinues,
  DEFAULT_STREAM_LOOP_MAX_CONTINUES,
  buildBatchNoticeText,
  buildBatchContinuationPrompt,
  normalizeBatchContinuationMax,
  DEFAULT_BATCH_CONTINUATION_MAX,
} from '../stream-loop-continuation.js';

describe('buildLoopContinuationPrompt (CHAT-LOOP-CONT)', () => {
  it('anchors the continuation on the last coherent reasoning and forbids repeating it', () => {
    const prompt = buildLoopContinuationPrompt('thinking', 'analyzing the peer runtime Map lifecycle');
    expect(prompt).toContain('[SYSTEM NOTE]');
    expect(prompt).toContain('repetition loop');
    expect(prompt).toContain('analyzing the peer runtime Map lifecycle');
    expect(prompt).toContain('Do NOT repeat that reasoning');
    expect(prompt).not.toContain('give your final answer');
    expect(prompt).toContain('Do NOT summarize or stop prematurely');
    expect(prompt).toContain('STOP looking for them immediately');
    expect(prompt).toContain('mem_search');
    expect(prompt).not.toContain('npx tsc --noEmit');
  });

  it('works for the answer surface too', () => {
    const prompt = buildLoopContinuationPrompt('answer', 'the answer so far said X');
    expect(prompt).toContain('Do NOT repeat that answer');
    expect(prompt).toContain('Do NOT summarize or stop prematurely');
    expect(prompt).toContain('the answer so far said X');
  });

  it('falls back to a restart hint when no coherent anchor exists (pure-loop buffer)', () => {
    const prompt = buildLoopContinuationPrompt('thinking', '');
    expect(prompt).toContain('(nothing coherent captured');
  });
});

describe('buildLoopNoticeText (CHAT-LOOP-CONT)', () => {
  it('announces the auto-continue while budget remains', () => {
    expect(buildLoopNoticeText('thinking', false)).toContain('auto-continuing');
    expect(buildLoopNoticeText('thinking', false)).toContain('Thinking loop');
  });

  it('announces a VISIBLE stop when the continuation budget is exhausted', () => {
    const notice = buildLoopNoticeText('answer', true);
    expect(notice).toContain('limit reached');
    expect(notice).toContain('stopped here');
  });
});

describe('normalizeStreamLoopMaxContinues', () => {
  it('defaults to 1 for unset/invalid values', () => {
    expect(normalizeStreamLoopMaxContinues(undefined)).toBe(DEFAULT_STREAM_LOOP_MAX_CONTINUES);
    expect(normalizeStreamLoopMaxContinues(Number.NaN)).toBe(DEFAULT_STREAM_LOOP_MAX_CONTINUES);
    expect(normalizeStreamLoopMaxContinues(-3)).toBe(DEFAULT_STREAM_LOOP_MAX_CONTINUES);
  });

  it('honors a configured budget and caps it', () => {
    expect(normalizeStreamLoopMaxContinues(0)).toBe(0);
    expect(normalizeStreamLoopMaxContinues(2)).toBe(2);
    expect(normalizeStreamLoopMaxContinues(99)).toBe(5);
  });
});

describe('batch-continuation helpers', () => {
  it('normalizes batch continuation max with default and ceiling', () => {
    expect(normalizeBatchContinuationMax(undefined)).toBe(DEFAULT_BATCH_CONTINUATION_MAX);
    expect(normalizeBatchContinuationMax(-1)).toBe(DEFAULT_BATCH_CONTINUATION_MAX);
    expect(normalizeBatchContinuationMax(3)).toBe(3);
    expect(normalizeBatchContinuationMax(20)).toBe(8);
  });

  it('builds checkpoint notice text', () => {
    expect(buildBatchNoticeText()).toBe('_(📦 Batch exploration checkpoint — saving evidence & continuing next batch…)_');
  });

  it('builds batch continuation prompt with accumulated evidence and instructions', () => {
    const prompt = buildBatchContinuationPrompt('Found defect in parser.ts', 1, 5);
    expect(prompt).toContain('[SYSTEM NOTE: BATCH CONTINUATION] [Batch 2 of 5]');
    expect(prompt).toContain('Accumulated Evidence So Far');
    expect(prompt).toContain('Found defect in parser.ts');
    expect(prompt).toContain('Do NOT stop or terminate the analysis yet');
    expect(prompt).toContain('scanning the REMAINING unscanned areas of the workspace');
  });
});
