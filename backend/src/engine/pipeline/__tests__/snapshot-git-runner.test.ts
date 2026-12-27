/**
 * SA4E-459 C2 — a git TIMEOUT must never be read as "not a git repository".
 * Reproduces the incremental-snapshot flake: under load `git rev-parse HEAD`
 * timed out, the runner answered null and the snapshot was minted on a
 * synthetic `workspace:` commit (commit_id changed for an unchanged HEAD).
 */
import { describe, it, expect } from 'vitest';
import { runGit, GitUnavailableError, type GitExec } from '../snapshot-git-runner.js';

/** A child_process failure of the given shape. */
const failure = (fields: Record<string, unknown>): Error => Object.assign(new Error('git failed'), fields);

/** An exec that plays the given outcomes in order (an Error is thrown) and counts its calls. */
function scripted(...outcomes: Array<string | Error>): GitExec & { calls: number } {
  const exec = ((): string => {
    const next = outcomes[Math.min(exec.calls++, outcomes.length - 1)];
    if (next instanceof Error) throw next;
    return next;
  }) as GitExec & { calls: number };
  exec.calls = 0;
  return exec;
}
const TIMEOUT = () => failure({ code: 'ETIMEDOUT', signal: 'SIGTERM' });

describe('snapshot-git-runner.runGit', () => {
  it('returns the trimmed stdout of a healthy call', () => {
    expect(runGit('/repo', ['rev-parse', 'HEAD'], scripted('abc123\n'))).toBe('abc123');
  });
  it('a non-zero exit (not a repository) is an answer: null, no retry', () => {
    const exec = scripted(failure({ status: 128, signal: null }));
    expect(runGit('/repo', ['rev-parse', 'HEAD'], exec)).toBeNull();
    expect(exec.calls).toBe(1);
  });
  it('git not installed (ENOENT) is null (the workspace cannot be read as git)', () => {
    expect(runGit('/repo', ['rev-parse', 'HEAD'], scripted(failure({ code: 'ENOENT' })))).toBeNull();
  });
  it('one timeout is retried and the real HEAD is returned', () => {
    const exec = scripted(TIMEOUT(), 'def456');
    expect(runGit('/repo', ['rev-parse', 'HEAD'], exec)).toBe('def456');
    expect(exec.calls).toBe(2);
  });
  it('a persistent timeout throws GitUnavailableError — never a guessed revision', () => {
    const exec = scripted(TIMEOUT(), TIMEOUT());
    let thrown: unknown = null;
    try { runGit('/repo', ['rev-parse', 'HEAD'], exec); } catch (err) { thrown = err; }
    expect(thrown).toBeInstanceOf(GitUnavailableError);
    expect((thrown as { code: string }).code).toBe('GIT_UNAVAILABLE');
    expect((thrown as Error).message).toContain('git rev-parse HEAD');
    expect(exec.calls).toBe(2);
  });
});
