/** SA4E-445 B1: the loop rules — free gate, strict heuristic, two-tier cascade. */
import { describe, it, expect } from 'vitest';
import {
  DEFAULT_THRESHOLDS, assessAbort, gateForJudge, isStuck, nudgeText, scaledThresholds,
} from '../loop-rules.js';
import { SpiralState } from '../spiral-state.js';

/** Builds a state that looks like a doomed spiral. */
function spiralState(): SpiralState {
  const s = new SpiralState();
  const fail = 'TypeError: cannot read property x of undefined';
  for (let i = 0; i < 12; i++) {
    s.update({ toolName: 'edit', input: { path: 'src/a.ts' }, resultText: '' });
    s.update({ toolName: 'bash', input: { command: 'npm test' }, resultText: fail, failed: true });
  }
  return s;
}

describe('gateForJudge', () => {
  it('stays CLOSED before the loop has had time to form', () => {
    const s = new SpiralState();
    s.update({ toolName: 'bash', input: { command: 'npm test' }, resultText: 'Error: x', failed: true });
    expect(gateForJudge(s)).toBe(false);
  });

  it('OPENS on a repeated identical failure', () => {
    const s = spiralState();
    expect(gateForJudge(s)).toBe(true);
  });
});

describe('isStuck', () => {
  it('requires churn AND errors AND stagnation', () => {
    const s = new SpiralState();
    for (let i = 0; i < 20; i++) s.update({ toolName: 'bash', input: { command: `echo ${i}` }, resultText: '' });
    expect(isStuck(s)).toBe(false);
  });

  it('accepts a real spiral', () => {
    expect(isStuck(spiralState())).toBe(true);
  });
});

describe('assessAbort', () => {
  it('never aborts a productive trajectory (no judge, no envelope)', async () => {
    const s = new SpiralState();
    for (let i = 0; i < 30; i++) s.update({ toolName: 'bash', input: { command: `echo ${i}` }, resultText: '' });
    const r = await assessAbort(s);
    expect(r.abort).toBe(false);
    expect(r.reason).toBe('not-stuck');
  });

  it('aborts on the FREE fallback only past the envelope', async () => {
    const s = spiralState();
    const inside = await assessAbort(s, 30);
    expect(inside.abort).toBe(false);
    expect(inside.reason).toBe('stuck-but-within-envelope');
    const past = await assessAbort(s, 10);
    expect(past.abort).toBe(true);
    expect(past.reason).toContain('envelope:');
  });

  it('lets the judge VETO an over-envelope trajectory (ambiguity spares the turn)', async () => {
    const s = spiralState();
    const judge = async () => ({ stuck: null, confidence: 0, reason: 'ambiguous' });
    // Envelope 20: the trajectory is past it, but the hard backstop (20 × 2.5)
    // is still far away — so the judge decides, and an ambiguous verdict spares.
    const r = await assessAbort(s, 20, judge);
    expect(r.abort).toBe(false);
    expect(r.reason).toBe('judge-ambiguous-spared');
  });

  it('aborts when the judge is confident the trajectory is stuck', async () => {
    const s = spiralState();
    const judge = async () => ({ stuck: true, confidence: 0.9, reason: 'same failure' });
    const r = await assessAbort(s, undefined, judge);
    expect(r.abort).toBe(true);
    expect(r.reason).toContain('judge-stuck@0.90');
  });

  it('does NOT consult the judge while the free gate is closed', async () => {
    const s = new SpiralState();
    for (let i = 0; i < 30; i++) s.update({ toolName: 'bash', input: { command: `echo ${i}` }, resultText: '' });
    let called = 0;
    const judge = async () => { called += 1; return { stuck: true, confidence: 1, reason: 'x' }; };
    const r = await assessAbort(s, undefined, judge);
    expect(called).toBe(0);
    expect(r.reason).toBe('gate-closed');
  });

  it('applies the HARD BACKSTOP before the judge — the judge cannot veto it', async () => {
    const s = spiralState();
    const thr = { ...DEFAULT_THRESHOLDS, backstopTurns: 5 };
    const judge = async () => ({ stuck: false, confidence: 1, reason: 'productive' });
    const r = await assessAbort(s, undefined, judge, thr);
    expect(r.abort).toBe(true);
    expect(r.reason).toContain('backstop:');
  });
});

describe('nudgeText', () => {
  it('mirrors the agent own actions and NEVER tells it to stop', () => {
    const s = spiralState();
    const text = nudgeText(s);
    expect(text).toContain('a.ts');
    expect(text).toContain('Do NOT stop');
    expect(text.toLowerCase()).not.toContain('give up');
  });

  it('includes repeated tool call signature when the same call is repeated (SA4E-445 fix #2)', () => {
    const s = new SpiralState();
    // Simulate 3 repeated denied sandbox_exec calls with python -c
    const deniedArgs = { executable: 'python', args: ['-c', 'import os; print(os.getcwd())'] };
    const canonical = 'python|{"executable":"python","args":["-c","import os; print(os.getcwd())"]}';
    for (let i = 0; i < 3; i++) {
      s.update({ toolName: 'sandbox_exec', input: deniedArgs, resultText: 'DANGEROUS_ARG_FORBIDDEN: python -c', failed: true, canonicalArgs: canonical });
    }
    const text = nudgeText(s);
    expect(text).toContain('python|');
    expect(text).toContain('repeated 3 time(s)');
  });
});

describe('scaledThresholds', () => {
  it('returns the base verbatim for the default level', () => {
    expect(scaledThresholds('default')).toEqual(DEFAULT_THRESHOLDS);
  });

  it('makes the aggressive level more trigger-happy', () => {
    const aggressive = scaledThresholds('aggressive');
    expect(aggressive.gateMinTurns).toBeLessThan(DEFAULT_THRESHOLDS.gateMinTurns);
    expect(aggressive.judgeConfidence).toBeLessThan(DEFAULT_THRESHOLDS.judgeConfidence);
  });

  it('falls back to the base for an unknown level', () => {
    expect(scaledThresholds('nope')).toEqual(DEFAULT_THRESHOLDS);
  });
});
