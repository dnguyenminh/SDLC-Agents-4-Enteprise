/** SA4E-445 B1: the paid judge and the redirect writer. */
import { describe, it, expect } from 'vitest';
import { llmNudgeWriter, llmStuckJudge, parseJsonObject, parseVerdict } from '../judge.js';

describe('parseJsonObject', () => {
  it('extracts the JSON object out of a chatty reply', () => {
    expect(parseJsonObject('Here you go: {"stuck": true} — done')).toEqual({ stuck: true });
  });

  it('returns undefined for a reply without JSON', () => {
    expect(parseJsonObject('I cannot tell.')).toBeUndefined();
  });
});

describe('parseVerdict', () => {
  it('reads stuck, confidence and reason', () => {
    const v = parseVerdict('{"stuck": true, "confidence": 0.8, "reason": "same edit"}', 42);
    expect(v.stuck).toBe(true);
    expect(v.confidence).toBe(0.8);
    expect(v.reason).toBe('same edit');
    expect(v.tokens).toBe(42);
  });

  it('clamps the confidence into [0,1]', () => {
    expect(parseVerdict('{"stuck": false, "confidence": 5}', 0).confidence).toBe(1);
  });

  it('treats an unusable reply as ambiguous', () => {
    const v = parseVerdict('not json', 10);
    expect(v.stuck).toBeNull();
    expect(v.tokens).toBe(10);
  });
});

describe('llmStuckJudge', () => {
  it('returns the runner verdict and its token cost', async () => {
    const v = await llmStuckJudge('digest', async () => ({
      raw: '{"stuck": true, "confidence": 0.95, "reason": "loop"}', tokens: 120,
    }));
    expect(v.stuck).toBe(true);
    expect(v.confidence).toBe(0.95);
    expect(v.tokens).toBe(120);
  });

  it('falls back to ambiguous when the runner fails', async () => {
    const v = await llmStuckJudge('digest', async () => { throw new Error('boom'); });
    expect(v.stuck).toBeNull();
    expect(v.tokens).toBe(0);
    expect(v.reason).toContain('runner-error');
  });

  it('does nothing without a runner', async () => {
    const v = await llmStuckJudge('digest', undefined);
    expect(v.stuck).toBeNull();
    expect(v.reason).toBe('no-runner');
  });
});

describe('llmNudgeWriter', () => {
  it('returns the written redirect', async () => {
    const r = await llmNudgeWriter('digest', async () => ({ raw: '  try another file  ', tokens: 30 }));
    expect(r.text).toBe('try another file');
    expect(r.tokens).toBe(30);
  });

  it('returns an empty redirect when the runner fails, so the free template is used', async () => {
    const r = await llmNudgeWriter('digest', async () => { throw new Error('boom'); });
    expect(r.text).toBe('');
    expect(r.tokens).toBe(0);
  });
});
