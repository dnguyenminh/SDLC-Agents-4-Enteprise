/** SA4E-445 B1: the spiral-state fold — the signals the guard reads. */
import { describe, it, expect } from 'vitest';
import { SpiralState } from '../spiral-state.js';
import { basename, canonTool, failureSig } from '../spiral-helpers.js';

describe('canonTool', () => {
  it('maps every agent-style tool name onto one canonical name', () => {
    expect(canonTool('powershell')).toBe('bash');
    expect(canonTool('sandbox_exec')).toBe('bash');
    expect(canonTool('read')).toBe('view');
    expect(canonTool('find')).toBe('glob');
    expect(canonTool('write')).toBe('create');
    expect(canonTool('unknown_tool')).toBe('unknown_tool');
  });
});

describe('basename', () => {
  it('takes the last component in either separator', () => {
    expect(basename('C:\\repo\\pkg\\mod.ts')).toBe('mod.ts');
    expect(basename('pkg/mod.ts')).toBe('mod.ts');
    expect(basename('')).toBe('');
  });
});

describe('failureSig', () => {
  it('gives the SAME signature to two runs that fail the same way', () => {
    const out = 'TypeError: cannot read property of undefined\n  at foo';
    const a = failureSig(out);
    const b = failureSig(out);
    expect(a).toBeDefined();
    expect(a).toBe(b);
  });

  it('gives DIFFERENT signatures to different failures', () => {
    const a = failureSig('TypeError: x is not a function');
    const b = failureSig('AssertionError: expected 1 to equal 2');
    expect(a).not.toBe(b);
  });

  it('returns undefined for an output with no failure marker', () => {
    expect(failureSig('all good')).toBeUndefined();
  });
});

describe('SpiralState', () => {
  it('counts edits per file and derives the churn', () => {
    const s = new SpiralState();
    s.update({ toolName: 'edit', input: { path: 'src/a.ts' }, resultText: '' });
    s.update({ toolName: 'write', input: { path: 'src/a.ts' }, resultText: '' });
    s.update({ toolName: 'edit', input: { path: 'src/b.ts' }, resultText: '' });
    expect(s.editChurn).toBe(2);
    expect(s.distinctEditFiles).toBe(3 - 1);
  });

  it('counts a verification run when the command runs tests', () => {
    const s = new SpiralState();
    s.update({ toolName: 'bash', input: { command: 'npx vitest run src' }, resultText: '' });
    s.update({ toolName: 'bash', input: { command: 'git status' }, resultText: '' });
    expect(s.testRuns).toBe(1);
  });

  it('counts a repeated identical failure as stagnation', () => {
    const s = new SpiralState();
    const out = 'TypeError: cannot read property x of undefined';
    s.update({ toolName: 'bash', input: { command: 'npm test' }, resultText: out, failed: true });
    s.update({ toolName: 'edit', input: { path: 'a.ts' }, resultText: '' });
    s.update({ toolName: 'bash', input: { command: 'npm test' }, resultText: out, failed: true });
    expect(s.errorOutputs).toBe(2);
    expect(s.repeatedFailSigs).toBe(1);
    expect(s.stagnation).toBe(0.5);
  });

  it('does NOT count a failed-looking output of a CONTENT tool as a failure', () => {
    const s = new SpiralState();
    s.update({ toolName: 'read', input: { path: 'a.ts' }, resultText: 'assert(1 === 1)' });
    expect(s.errorOutputs).toBe(0);
  });

  it('keeps the digest leakage-safe — no file CONTENT, only basenames and signatures', () => {
    const s = new SpiralState();
    s.update({ toolName: 'edit', input: { path: 'src/secret.ts' }, resultText: '' });
    s.update({ toolName: 'bash', input: { command: 'npm test' }, resultText: 'Error: boom', failed: true });
    const digest = s.recentDigest();
    expect(digest).toContain('secret.ts');
    expect(digest).toContain('err#');
    expect(digest).not.toContain('boom');
  });

  it('caps the rolling action log at 40 entries', () => {
    const s = new SpiralState();
    for (let i = 0; i < 60; i++) s.update({ toolName: 'bash', input: { command: `echo ${i}` }, resultText: '' });
    expect(s.recent).toHaveLength(40);
    expect(s.turns).toBe(60);
  });
});
